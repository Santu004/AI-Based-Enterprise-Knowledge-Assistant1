import crypto from "crypto";
import mongoose from "mongoose";
import XLSX from "xlsx";

import Employee from "../models/employee.schema.js";
import { AppError } from "../utils/AppError.js";
import { buildTempPasswordState } from "../utils/generatePassword.js";
import { hashPassword } from "../utils/hash.js";
import { createEmployeeSchema } from "../validators/employee.validator.js";
import { sendEmployeeCredentialsToMail } from "./email.service.js";

const DEFAULT_EMPLOYEE_PAGE_LIMIT = 20;
const MAX_EMPLOYEE_PAGE_LIMIT = 100;
export const MAX_IMPORT_ROWS = 1000;
const XLSX_ZIP_MAGIC = Buffer.from([0x50, 0x4b, 0x03, 0x04]);

const assertValidCompanyId = (companyId) => {
    if (!companyId || !mongoose.isValidObjectId(companyId)) {
        throw new AppError("Invalid company ID", 400);
    }
};

const parsePositiveInt = (rawValue, defaultValue, maxValue, fieldName) => {
    if (rawValue === undefined || rawValue === null || rawValue === "") {
        return defaultValue;
    }

    const parsed = Number(rawValue);
    if (!Number.isInteger(parsed) || parsed < 1) {
        throw new AppError(`Invalid ${fieldName} parameter`, 400);
    }

    return maxValue ? Math.min(parsed, maxValue) : parsed;
};

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export const getEmployees = async ({
    companyId,
    page,
    limit,
    search,
    status,
} = {}) => {
    assertValidCompanyId(companyId);

    const parsedPage = parsePositiveInt(page, 1, null, "page");
    const parsedLimit = parsePositiveInt(limit, DEFAULT_EMPLOYEE_PAGE_LIMIT, MAX_EMPLOYEE_PAGE_LIMIT, "limit");

    const filter = { companyId };

    if (status !== undefined && status !== null && status !== "") {
        if (status === "active") {
            filter.isActive = true;
        } else if (status === "inactive") {
            filter.isActive = false;
        } else {
            throw new AppError("Invalid status filter", 400);
        }
    }

    if (typeof search === "string" && search.trim()) {
        const searchRegex = new RegExp(escapeRegex(search.trim()), "i");
        filter.$or = [
            { name: searchRegex },
            { email: searchRegex },
            { empId: searchRegex },
        ];
    }

    const [employees, total] = await Promise.all([
        Employee.find(filter)
            .sort({ createdAt: -1, _id: -1 })
            .skip((parsedPage - 1) * parsedLimit)
            .limit(parsedLimit)
            .select("-passwordHash -password")
            .lean(),
        Employee.countDocuments(filter),
    ]);

    return {
        employees,
        pagination: {
            page: parsedPage,
            limit: parsedLimit,
            total,
            totalPages: Math.ceil(total / parsedLimit) || 1,
        },
    };
};

export const updateEmployeeStatus = async ({ employeeId, companyId, isActive }) => {
    assertValidCompanyId(companyId);

    if (!employeeId || !mongoose.isValidObjectId(employeeId)) {
        throw new AppError("Employee not found", 404);
    }

    if (typeof isActive !== "boolean") {
        throw new AppError("isActive must be a boolean", 400);
    }

    const updateQuery =
        isActive === false
            ? { $set: { isActive: false }, $inc: { sessionVersion: 1 } }
            : { $set: { isActive: true } };

    const employee = await Employee.findOneAndUpdate(
        { _id: employeeId, companyId },
        updateQuery,
        { new: true }
    )
        .select("-passwordHash -password")
        .lean();

    if (!employee) {
        throw new AppError("Employee not found", 404);
    }

    return employee;
};

export const createEmployee = async (body = {}, companyId) => {
    assertValidCompanyId(companyId);

    const {
        empId,
        department,
        name,
        email,
    } = body || {};

    if (
        (typeof empId !== "string" && typeof empId !== "number") ||
        typeof name !== "string" ||
        typeof email !== "string"
    ) {
        throw new AppError("Employee ID, name and email are required", 400);
    }

    const normalizedEmpId = String(empId).trim();
    const normalizedName = name.trim();
    const normalizedEmail = email.trim().toLowerCase();
    const normalizedDepartment = typeof department === "string" ? department.trim() : undefined;

    if (!normalizedEmpId || !normalizedName || !normalizedEmail) {
        throw new AppError("Employee ID, name and email are required", 400);
    }

    const existingEmployee = await Employee.findOne({
        $or: [
            { companyId, empId: normalizedEmpId },
            { email: normalizedEmail },
        ],
    });

    if (existingEmployee) {
        throw new AppError("Employee ID or email already exists", 409);
    }

    // Generate temporary password
    const temporaryPassword = crypto
        .randomBytes(9)
        .toString("base64")
        .slice(0, 12);

    const passwordHash = await hashPassword(temporaryPassword);

    let employee;
    try {
        employee = await Employee.create({
            companyId,
            empId: normalizedEmpId,
            department: normalizedDepartment,
            name: normalizedName,
            email: normalizedEmail,
            passwordHash,
            role: "employee",
            ...buildTempPasswordState(),
            isActive: true,
        });
    } catch (error) {
        if (error.code === 11000) {
            throw new AppError("Employee ID or email already exists", 409);
        }
        if (error.name === "ValidationError") {
            throw new AppError(error.message, 400);
        }
        throw error;
    }

    try {
        await sendEmployeeCredentialsToMail({
            email: normalizedEmail,
            name: normalizedName,
            temporaryPassword,
        });

        employee.credentialsEmailStatus = "sent";
        await employee.save();
    } catch (emailError) {
        employee.credentialsEmailStatus = "failed";
        await employee.save();
        console.error(`Failed to send credential email to ${normalizedEmail}:`, emailError.message);
        throw new AppError("Employee created, but failed to send credentials email", 502);
    }

    return {
        message: "Employee created successfully",
        employeeId: employee._id,
        department: employee.department || "NA",
        name: employee.name,
        email: employee.email,
        credentialsEmailStatus: employee.credentialsEmailStatus,
    };
};

// empId | department | name | email
// Import employees directly from an uploaded .xlsx Buffer
export const createEmployeesFromExcel = async (fileBuffer, companyId) => {
    assertValidCompanyId(companyId);

    if (!Buffer.isBuffer(fileBuffer) || fileBuffer.length === 0) {
        throw new AppError("Excel file is empty", 400);
    }

    if (
        fileBuffer.length < XLSX_ZIP_MAGIC.length ||
        !fileBuffer.subarray(0, XLSX_ZIP_MAGIC.length).equals(XLSX_ZIP_MAGIC)
    ) {
        throw new AppError("Invalid .xlsx file", 400);
    }

    let workbook;
    try {
        workbook = XLSX.read(fileBuffer, {
            type: "buffer",
            sheetRows: MAX_IMPORT_ROWS + 2,
            cellFormula: false,
            cellHTML: false,
            cellStyles: false,
        });
    } catch {
        throw new AppError("Invalid .xlsx file", 400);
    }

    const sheetName = workbook.SheetNames[0];
    if (!sheetName) {
        throw new AppError("Excel file does not contain a sheet", 400);
    }

    const worksheet = workbook.Sheets[sheetName];
    const employees = XLSX.utils.sheet_to_json(worksheet, { defval: undefined });

    if (employees.length === 0) {
        throw new AppError("Excel file is empty", 400);
    }

    if (employees.length > MAX_IMPORT_ROWS) {
        throw new AppError(`Excel file exceeds maximum of ${MAX_IMPORT_ROWS} rows`, 413);
    }

    const createdEmployees = [];
    const failedEmployees = [];

    for (let i = 0; i < employees.length; i++) {
        const employeeData = employees[i] || {};
        const rowNumber =
            typeof employeeData.__rowNum__ === "number"
                ? employeeData.__rowNum__ + 1
                : i + 2;

        const rawDepartment = employeeData.department;
        const candidateRow = {
            empId: employeeData.empId,
            department:
                rawDepartment === undefined || rawDepartment === null || rawDepartment === ""
                    ? undefined
                    : String(rawDepartment),
            name: employeeData.name,
            email: employeeData.email,
        };

        const parsed = createEmployeeSchema.safeParse(candidateRow);
        if (!parsed.success) {
            failedEmployees.push({
                row: rowNumber,
                empId: employeeData.empId ?? null,
                department: rawDepartment ?? null,
                name: employeeData.name ?? null,
                email: employeeData.email ?? null,
                reason: parsed.error.issues.map((issue) => issue.message).join("; "),
            });
            continue;
        }

        const normalizedEmpId = String(parsed.data.empId).trim();
        const normalizedDepartment = parsed.data.department;
        const normalizedName = parsed.data.name;
        const normalizedEmail = parsed.data.email;

        try {
            const existingEmployee = await Employee.findOne({
                $or: [
                    { companyId, empId: normalizedEmpId },
                    { email: normalizedEmail },
                ],
            });

            if (existingEmployee) {
                failedEmployees.push({
                    row: rowNumber,
                    empId: normalizedEmpId,
                    department: normalizedDepartment ?? null,
                    name: normalizedName,
                    email: normalizedEmail,
                    reason: "Employee ID or email already exists",
                });
                continue;
            }

            const temporaryPassword = crypto
                .randomBytes(9)
                .toString("base64")
                .slice(0, 12);
            const passwordHash = await hashPassword(temporaryPassword);

            const employee = await Employee.create({
                companyId,
                empId: normalizedEmpId,
                department: normalizedDepartment,
                name: normalizedName,
                email: normalizedEmail,
                passwordHash,
                role: "employee",
                ...buildTempPasswordState(),
                isActive: true,
            });

            const entry = {
                row: rowNumber,
                employeeId: employee._id,
                empId: normalizedEmpId,
                name: normalizedName,
                email: normalizedEmail,
                emailStatus: "pending",
            };
            createdEmployees.push(entry);

            try {
                await sendEmployeeCredentialsToMail({
                    email: normalizedEmail,
                    name: normalizedName,
                    temporaryPassword,
                });

                employee.credentialsEmailStatus = "sent";
                await employee.save();
                entry.emailStatus = "sent";
            } catch (emailError) {
                console.error("Failed to send employee credential email:", {
                    row: rowNumber,
                    errorType: emailError?.name || "Error",
                });

                employee.credentialsEmailStatus = "failed";
                await employee.save();
                entry.emailStatus = "failed";
                entry.emailReason = "Failed to send email";
            }
        } catch (error) {
            if (error?.code === 11000) {
                failedEmployees.push({
                    row: rowNumber,
                    empId: normalizedEmpId,
                    department: normalizedDepartment ?? null,
                    name: normalizedName,
                    email: normalizedEmail,
                    reason: "Employee ID or email already exists",
                });
                continue;
            }

            if (error?.name === "ValidationError") {
                failedEmployees.push({
                    row: rowNumber,
                    empId: normalizedEmpId,
                    department: normalizedDepartment ?? null,
                    name: normalizedName,
                    email: normalizedEmail,
                    reason: error.message || "Validation failed",
                });
                continue;
            }

            const infraError = new AppError(
                `Import aborted due to database error after ${createdEmployees.length} created and ${failedEmployees.length} failed rows`,
                503
            );
            infraError.importSummary = {
                total: employees.length,
                processed: i,
                created: createdEmployees.length,
                failed: failedEmployees.length,
                emailFailed: createdEmployees.filter((item) => item.emailStatus === "failed").length,
                createdEmployees,
                failedEmployees,
            };
            throw infraError;
        }
    }

    return {
        message: "Employee import completed",
        total: employees.length,
        created: createdEmployees.length,
        failed: failedEmployees.length,
        emailFailed: createdEmployees.filter((item) => item.emailStatus === "failed").length,
        createdEmployees,
        failedEmployees,
    };
};

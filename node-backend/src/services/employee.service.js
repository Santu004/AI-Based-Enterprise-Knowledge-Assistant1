import crypto from "crypto";
import mongoose from "mongoose";
import XLSX from "xlsx";

import Employee from "../models/employee.schema.js";
import { AppError } from "../utils/AppError.js";
import { hashPassword } from "../utils/hash.js";
import { sendEmployeeCredentialsToMail } from "./email.service.js";

const assertValidCompanyId = (companyId) => {
    if (!companyId || !mongoose.isValidObjectId(companyId)) {
        throw new AppError("Invalid company ID", 400);
    }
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
            isFirstLogin: true,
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
// Import employees from Excel
export const createEmployeesFromExcel = async (fileUrl, companyId) => {
    assertValidCompanyId(companyId);

    // 1. Download Excel file from Cloudinary**
    const response = await fetch(fileUrl);

    if (!response.ok) {
        throw new AppError("Failed to download Excel file from Cloudinary", 502);
    }

    // Convert the downloaded Excel file into a Buffer.
    // This allows XLSX to process the file directly from memory.
    const buffer = Buffer.from(
        await response.arrayBuffer()
    );

    // 2. Read and parse the Excel file**
    const workbook = XLSX.read(buffer);

    // Use the first sheet from the Excel workbook.
    const sheetName = workbook.SheetNames[0];

    if (!sheetName) {
        throw new AppError("Excel file does not contain a sheet", 400);
    }

    const worksheet = workbook.Sheets[sheetName];

    // Convert Excel rows into JavaScript objects.
    const employees = XLSX.utils.sheet_to_json(
        worksheet
    );

    if (employees.length === 0) {
        throw new AppError("Excel file is empty", 400);
    }

    // 3. Prepare result arrays**

    // Employees that were successfully created in MongoDB.
    const createdEmployees = [];

    // Excel rows that could not be created.
    const failedEmployees = [];

    // 4. Process each Excel row**
    for (let i = 0; i < employees.length; i++) {

        const employeeData = employees[i];

        const {
            empId,
            department,
            name,
            email,
        } = employeeData;

        // 4.1 Validate required fields*
        if (!empId || !name || !email) {

            failedEmployees.push({
                row: i + 2,
                empId: empId ?? null,
                department: department ?? null,
                name: name ?? null,
                email: email ?? null,
                reason:
                    "Employee ID, name and email are required",
            });

            // Skip this row and process the next employee.
            continue;
        }

        // 4.2 Normalize input data*
        const normalizedEmpId =
            String(empId).trim();

        const normalizedEmail =
            String(email)
                .trim()
                .toLowerCase();

        // 4.3 Check whether employee already exists*
        const existingEmployee =
            await Employee.findOne({
                $or: [
                    { companyId, empId: normalizedEmpId },
                    { email: normalizedEmail },
                ],
            });

        if (existingEmployee) {

            failedEmployees.push({
                row: i + 2,
                empId: normalizedEmpId,
                department: department ?? null,
                name: name ?? null,
                email: normalizedEmail,
                reason:
                    "Employee ID or email already exists",
            });

            // This employee already exists.
            // Do not create another account.
            continue;
        }

        // 4.4 Generate temporary password*
        const temporaryPassword =
            crypto
                .randomBytes(9)
                .toString("base64")
                .slice(0, 12);

        // 4.5 Hash temporary password*
        const passwordHash =
            await hashPassword(
                temporaryPassword
            );

        // 4.6 Create employee in MongoDB*
        try {

            const employee =
                await Employee.create({
                    companyId,
                    empId: normalizedEmpId,
                    department,
                    name,
                    email: normalizedEmail,
                    passwordHash,
                    role: "employee",
                    isFirstLogin: true,
                    isActive: true,
                });

            // 4.7 Employee created successfully*
            createdEmployees.push({
                row: i + 2,
                employeeId: employee._id,
                empId: normalizedEmpId,
                name,
                email: normalizedEmail,
                emailStatus: "pending",
            });

            // 4.8 Send temporary credentials by email*
            try {

                await sendEmployeeCredentialsToMail({
                    email: normalizedEmail,
                    name,
                    temporaryPassword,
                });

                // Email was successfully sent.
                employee.credentialsEmailStatus = "sent";

                await employee.save();

                createdEmployees[
                    createdEmployees.length - 1
                ].emailStatus = "sent";

            } catch (emailError) {

                // Employee was already created successfully.
                // Only the email delivery failed.
                console.error(
                    `Failed to send email to ${normalizedEmail}:`,
                    emailError.message
                );

                employee.credentialsEmailStatus = "failed";

                await employee.save();

                createdEmployees[
                    createdEmployees.length - 1
                ].emailStatus = "failed";

                createdEmployees[
                    createdEmployees.length - 1
                ].emailReason =
                    emailError.message ||
                    "Failed to send email";
            }

        } catch (error) {

            // 4.9 Handle MongoDB duplicate-key error*
            if (error.code === 11000) {

                failedEmployees.push({
                    row: i + 2,
                    empId: normalizedEmpId,
                    email: normalizedEmail,
                    reason:
                        "Employee ID or email already exists",
                });

                continue;
            }

            // 4.10 Handle unexpected database errors*
            throw error;
        }
    }

    // 5. Return import summary**
    return {
        message: "Employee import completed",
        total: employees.length,
        created: createdEmployees.length,
        failed: failedEmployees.length,
        emailFailed: createdEmployees.filter(
            employee =>
                employee.emailStatus === "failed"
        ).length,
        createdEmployees,
        failedEmployees,
    };
};

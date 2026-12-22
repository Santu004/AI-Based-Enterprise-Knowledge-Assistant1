import { AppError } from "../utils/AppError.js";
import { validateXlsxMagicBytes } from "../middleware/upload.middleware.js";
import {
    createEmployee,
    createEmployeesFromExcel,
    getEmployees,
    updateEmployeeStatus,
} from "../services/employee.service.js";

// List employees inside the admin's company
export const getEmployeesController = async (req, res, next) => {
    try {
        const result = await getEmployees({
            companyId: req.user.companyId,
            page: req.query.page,
            limit: req.query.limit,
            search: req.query.search,
            status: req.query.status,
        });

        res.status(200).json({
            success: true,
            employees: result.employees,
            pagination: result.pagination,
        });
    } catch (error) {
        next(error);
    }
};

// Update active/inactive status for an employee inside the admin's company
export const updateEmployeeStatusController = async (req, res, next) => {
    try {
        const { isActive } = req.body || {};
        const employee = await updateEmployeeStatus({
            employeeId: req.params.id,
            companyId: req.user.companyId,
            isActive,
        });

        res.status(200).json({
            success: true,
            message: "Employee status updated successfully",
            employee,
        });
    } catch (error) {
        next(error);
    }
};

// Create a single employee
export const createEmployeeController = async (req, res, next) => {
    try {
        const result = await createEmployee(req.body, req.user.companyId);

        res.status(201).json(result);
    } catch (error) {
        next(error);
    }
};

export const importEmployees = async (req, res, next) => {
    try {
        if (!req.file) {
            throw new AppError("Excel file is required", 400);
        }

        validateXlsxMagicBytes(req.file);

        const result = await createEmployeesFromExcel(req.file.buffer, req.user.companyId);

        res.status(201).json({
            message: "Employees imported successfully",
            result,
        });
    } catch (error) {
        next(error);
    }
};

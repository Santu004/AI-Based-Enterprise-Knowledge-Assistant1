import { z } from "zod";

const objectIdRegex = /^[a-fA-F0-9]{24}$/;

const optionalPositiveInt = (fieldName, maxValue) =>
    z
        .preprocess(
            (val) => (val === undefined || val === null || val === "" ? undefined : Number(val)),
            maxValue
                ? z.number().int(`${fieldName} must be an integer`).min(1, `${fieldName} must be at least 1`).max(maxValue, `${fieldName} must be at most ${maxValue}`).optional()
                : z.number().int(`${fieldName} must be an integer`).min(1, `${fieldName} must be at least 1`).optional()
        );

export const createEmployeeSchema = z.object({
    empId: z.union([
        z.string().trim().min(1, "Employee ID is required").max(64, "Employee ID must be at most 64 characters"),
        z.number().finite("Employee ID must be a valid number"),
    ]),
    department: z.string().trim().max(100, "Department must be at most 100 characters").optional(),
    name: z.string({ error: "Name is required" }).trim().min(2, "Name must be at least 2 characters").max(100, "Name must be at most 100 characters"),
    email: z.string({ error: "Email is required" }).trim().toLowerCase().min(1, "Email is required").pipe(z.email("Invalid email address")),
});

export const listEmployeesQuerySchema = z.object({
    page: optionalPositiveInt("page"),
    limit: optionalPositiveInt("limit", 100),
    search: z.string().trim().max(100, "search must be at most 100 characters").optional(),
    status: z.preprocess(
        (val) => (val === "" ? undefined : val),
        z.enum(["active", "inactive"], { error: "status must be 'active' or 'inactive'" }).optional()
    ),
});

export const employeeIdParamsSchema = z.object({
    id: z.string({ error: "Employee ID is required" }).regex(objectIdRegex, "Invalid employee ID"),
});

export const updateEmployeeStatusSchema = z.object({
    isActive: z.boolean({ error: "isActive must be a boolean" }),
});

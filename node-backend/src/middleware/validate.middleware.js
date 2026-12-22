import { AppError } from "../utils/AppError.js";

const formatIssues = (error) => {
    const issues = error?.issues || [];
    if (issues.length === 0) {
        return "Invalid request data";
    }

    return issues
        .map((issue) => {
            const field = issue.path?.length ? issue.path.join(".") : "field";
            return `${field}: ${issue.message}`;
        })
        .join("; ");
};

const assignSafely = (req, key, value) => {
    const proto = Object.getPrototypeOf(req);
    const descriptor =
        Object.getOwnPropertyDescriptor(req, key) ||
        (proto ? Object.getOwnPropertyDescriptor(proto, key) : undefined);

    if (descriptor && descriptor.get && !descriptor.set) {
        // Express 5 defines req.query as getter-only; validation already succeeded
        return;
    }

    try {
        req[key] = value;
    } catch {
        // Ignore read-only assignment safely
    }
};

export const validate = ({ body, params, query } = {}) => {
    return (req, res, next) => {
        const errors = [];

        if (params) {
            const parsed = params.safeParse(req.params ?? {});
            if (!parsed.success) {
                errors.push(formatIssues(parsed.error));
            } else {
                assignSafely(req, "params", parsed.data);
            }
        }

        if (query) {
            const parsed = query.safeParse(req.query ?? {});
            if (!parsed.success) {
                errors.push(formatIssues(parsed.error));
            } else {
                assignSafely(req, "query", parsed.data);
            }
        }

        if (body) {
            const parsed = body.safeParse(req.body ?? {});
            if (!parsed.success) {
                errors.push(formatIssues(parsed.error));
            } else {
                assignSafely(req, "body", parsed.data);
            }
        }

        if (errors.length > 0) {
            return next(new AppError(errors.join("; "), 400));
        }

        return next();
    };
};

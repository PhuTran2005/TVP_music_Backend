import { Request, Response, NextFunction } from "express";
import { ZodObject, ZodError } from "zod";
import httpStatus from "http-status";
import ApiError from "../utils/ApiError";

const validate =
  (schema: ZodObject<any>) =>
  (req: Request, res: Response, next: NextFunction) => {
    try {
      // Kiểm tra cả body, query và params
      schema.parse({
        body: req.body,
        query: req.query,
        params: req.params,
      });
      next();
    } catch (error) {
      if (error instanceof ZodError) {
        // Gom tất cả lỗi lại thành 1 chuỗi message
        const errorMessage = error.issues
          .map((issue) => issue.message)
          .join(", ");
        return next(new ApiError(httpStatus.BAD_REQUEST, errorMessage));
      }
      next(error);
    }
  };

export default validate;

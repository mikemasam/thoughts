import { type Request, type Response } from "express";
import z, { ZodError } from "zod";

export function expressCommon(req: Request, res: Response, next: any) {
  (res as any).$ok = (data?: any, message?: string, status?: number) => {
    res.json({
      status: status ?? 200,
      data: data ?? null,
      success: true,
      message: message ?? "Ok",
    });
  };
  (res as any).$created = (data?: any, message?: string) => {
    (res as any).$ok(data, message, 200);
  };
  (res as any).$error = (
    error_message?: string | any | z.ZodError,
    data?: any,
    status?: number,
  ) => {
    let message = "Error occured";
    if (typeof error_message == "string") {
      message = error_message;
    } else if (error_message?.issues) {
      message = error_message.issues
        .map((i: any) => `${i.path}=${i.message}`)
        .join(", ");
    }
    res.json({
      status: status ?? 400,
      data: data ?? null,
      success: false,
      message: message,
    });
  };

  (res as any).$paginate = async (query?: any, message?: string) => {
    if (!query || typeof query.toSQL !== "function") {
      throw new Error("$paginate Expected a Knex query builder");
    }
    const page = parseInt(req.query.page as string) || 1;
    const per_page = parseInt(req.query.per_page as string) || 10;
    const offset = (page - 1) * per_page;
    const result = await query.offset(offset).limit(per_page);
    (res as any).$ok(
      {
        data: result,
        page,
        per_page,
      },
      message,
    );
  };
  next();
}

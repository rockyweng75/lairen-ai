import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus } from '@nestjs/common';
import type { ProblemDetails } from '@home/shared';
import { zodToFieldErrors } from '@home/shared';
import type { Response } from 'express';
import type { z, ZodTypeAny } from 'zod';

/** 帶 RFC 7807 內容的例外 */
export class Problem extends HttpException {
  constructor(status: number, title: string, errors?: Record<string, string[]>, type = 'about:blank') {
    super({ type, title, status, ...(errors ? { errors } : {}) } satisfies ProblemDetails, status);
  }
}

export const badRequest = (title: string, errors?: Record<string, string[]>) => new Problem(400, title, errors);
export const forbidden = (title = '你沒有權限執行這個動作') => new Problem(403, title);
export const notFound = (title = '找不到資料') => new Problem(404, title);
export const conflict = (title: string) => new Problem(409, title);

/** 409 衝突：附上伺服器版本，用戶端提示並讓使用者選擇 */
export function conflictWithServer(title: string, server: unknown) {
  return new HttpException({ type: 'conflict', title, status: 409, server }, 409);
}

export function parse<S extends ZodTypeAny>(schema: S, value: unknown): z.output<S> {
  const r = schema.safeParse(value);
  if (!r.success) throw badRequest('輸入資料有誤', zodToFieldErrors(r.error));
  return r.data;
}

const DEFAULT_TITLE: Record<number, string> = {
  400: '輸入資料有誤',
  401: '請重新登入',
  403: '你沒有權限執行這個動作',
  404: '找不到資料',
  409: '資料衝突',
  500: '伺服器發生錯誤，請稍後再試',
};

@Catch()
export class ProblemDetailsFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    let body: ProblemDetails;
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const r = exception.getResponse();
      body =
        typeof r === 'object' && r !== null && 'title' in r
          ? (r as ProblemDetails)
          : { type: 'about:blank', title: DEFAULT_TITLE[status] ?? exception.message, status };
    } else {
      console.error(exception);
      body = { type: 'about:blank', title: DEFAULT_TITLE[500], status: HttpStatus.INTERNAL_SERVER_ERROR };
    }
    res.status(body.status).type('application/problem+json').json(body);
  }
}

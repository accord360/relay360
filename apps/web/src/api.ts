export type Channel = "email" | "whatsapp" | "sms";
export type Status =
  | "queued"
  | "submitted"
  | "delivered"
  | "failed"
  | "suppressed"
  | "delivery_unknown";
export type Parameters = Record<string, string>;
export type SendRequest =
  | {
      channel: "email";
      sender_id: string;
      to: string;
      purpose: "transactional" | "promotional";
      subject?: string;
      content:
        | { type: "text" | "html"; body: string }
        | { type: "saved_template"; name: string; values: Parameters }
        | { type: "template"; template_id: string; parameters: Parameters };
    }
  | {
      channel: "whatsapp";
      sender_id: string;
      to: string;
      template_id: string;
      parameters: Parameters;
    }
  | { channel: "sms"; sender_id: string; to: string; body: string };
export type Receipt = { message_id: string; status: "queued" };
export type MessageStatus = {
  message_id: string;
  channel: Channel;
  status: Status;
};
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}
export async function api<T>(
  key: string,
  path: string,
  options: {
    payload?: SendRequest;
    idempotency?: string;
    signal?: AbortSignal;
  } = {},
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api/v1/messages${path}`, {
      method: options.payload ? "POST" : "GET",
      cache: "no-store",
      credentials: "same-origin",
      signal: options.signal ?? AbortSignal.timeout(30000),
      headers: {
        ...(key === "__dashboard__" ? {} : { Authorization: `Bearer ${key}` }),
        ...(options.payload
          ? {
              "Content-Type": "application/json",
              "Idempotency-Key": options.idempotency!,
            }
          : {}),
      },
      body: options.payload ? JSON.stringify(options.payload) : undefined,
    });
  } catch {
    throw new ApiError(
      0,
      "unavailable",
      "The response could not be confirmed. Keep the same request and idempotency key when retrying.",
    );
  }
  const result = await response.json().catch(() => null);
  if (!response.ok)
    throw new ApiError(
      response.status,
      result?.code ?? "unavailable",
      result?.message ?? "The API returned an unexpected response.",
    );
  const validID =
    typeof result?.message_id === "string" &&
    /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(result.message_id);
  const valid =
    validID &&
    (options.payload
      ? result.status === "queued"
      : Object.hasOwn(statusInfo, result.status) &&
        ["email", "whatsapp", "sms"].includes(result.channel));
  if (!valid)
    throw new ApiError(
      0,
      "unavailable",
      "The API response could not be decoded. Acceptance may be uncertain.",
    );
  return result as T;
}
export const statusInfo: Record<
  Status,
  { label: string; detail: string; tone: string }
> = {
  queued: {
    label: "Queued",
    detail:
      "Relay360 accepted the message. It is waiting for dispatch; this is not provider acceptance or recipient delivery.",
    tone: "warning",
  },
  submitted: {
    label: "Submitted",
    detail:
      "The provider accepted the request. In simulation this is a simulated acceptance. Recipient delivery has not been confirmed.",
    tone: "success",
  },
  delivered: {
    label: "Delivered",
    detail:
      "The API reported delivery. This version has no callback ingestion and does not automatically establish recipient delivery.",
    tone: "success",
  },
  failed: {
    label: "Failed",
    detail:
      "The submission was definitely rejected. This release does not automatically retry provider rejections.",
    tone: "danger",
  },
  suppressed: {
    label: "Suppressed",
    detail:
      "Send policy blocked the queued message before provider submission. Review consent, suppression and sender configuration.",
    tone: "warning",
  },
  delivery_unknown: {
    label: "Delivery unknown",
    detail:
      "An attempt may be in flight, interrupted or ambiguous. Relay360 will not automatically resend it. Reconcile before creating a new send.",
    tone: "warning",
  },
};
export const errorHelp = (error: Error) =>
  error instanceof ApiError
    ? ({
        401: "Check your Relay360 API key or reconnect.",
        403: "Check the configured sender, approved template, recipient consent and suppressions.",
        404: "Check the message ID and API key. Messages are scoped to the authenticated tenant.",
        409: "This key belongs to another request. Retry its original payload or start a new message.",
        503: "Check API availability. A send may already have been accepted; reuse the original key.",
      }[error.status] ?? "")
    : "";

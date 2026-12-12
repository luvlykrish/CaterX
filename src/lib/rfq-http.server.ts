import { ObjectId } from "mongodb";
import { ZodError, type ZodType } from "zod";
import { verifySessionToken } from "./auth.server";
import { getMongoDb } from "./mongodb";
import { createRfq, createRfqInput, isObjectId, quoteInput, RfqApiError, submitRfqQuote } from "./rfq-api.server";
import { listRfqQuotes, quotePageInput, requestSamplePlate, sampleInput, sampleStatusInput, selectRfqQuote, updateSampleStatus } from "./rfq-decisions.server";
import { checkout, checkoutInput, linkedAccountInput, processPaymentEvent, setLinkedAccount, verifyPaymentSignature } from "./rfq-checkout.server";
import { commissionQuery, listCommissions, syncPayout } from "./commission-ledger.server";
import { getPaymentMode, listManualCommissions, manualPageInput, manualReferenceInput, paymentModeInput, setPaymentMode, verifyManualCommission } from "./rfq-manual-payment.server";

async function readBody(request: Request): Promise<Uint8Array> {
  const reader = request.body?.getReader();
  if (!reader) throw new RfqApiError(400, "JSON body is required");
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  for (;;) {
    const chunk = await reader.read();
    if (chunk.done) break;
    bytes += chunk.value.byteLength;
    if (bytes > 65536) {
      await reader.cancel();
      throw new RfqApiError(413, "Request body is too large");
    }
    chunks.push(chunk.value);
  }
  return Buffer.concat(chunks);
}

async function parseBody<T>(request: Request, schema: ZodType<T>): Promise<T> {
  if (request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/json") {
    throw new RfqApiError(415, "Content-Type must be application/json");
  }
  const text = new TextDecoder().decode(await readBody(request));
  let input: unknown;
  try { input = JSON.parse(text); } catch { throw new RfqApiError(400, "Invalid JSON"); }
  return schema.parse(input);
}

async function authenticatedUser(request: Request) {
  const token = /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  if (!token) throw new RfqApiError(401, "Bearer authentication required");
  const user = await verifySessionToken(token);
  if (!user) throw new RfqApiError(401, "Invalid session");
  return user;
}

async function respond(action: () => Promise<unknown>, status = 200) {
  try {
    return Response.json(await action(), { status, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof RfqApiError) return Response.json({ error: error.message }, { status: error.status });
    if (error instanceof ZodError) return Response.json({ error: "Invalid request", details: error.issues.map((issue) => ({ path: issue.path, message: issue.message })) }, { status: 400 });
    console.error("RFQ API failed", error);
    return Response.json({ error: "Unable to process RFQ request" }, { status: 500 });
  }
}

export async function postRfq(request: Request) {
  return respond(async () => {
    const user = await authenticatedUser(request);
    const input = await parseBody(request, createRfqInput);
    return createRfq(await getMongoDb(), user, input);
  }, 201);
}

export async function postRfqQuote(request: Request, id: string) {
  return respond(async () => {
    const user = await authenticatedUser(request);
    if (!isObjectId(id)) throw new RfqApiError(400, "Invalid RFQ id");
    const input = await parseBody(request, quoteInput);
    return submitRfqQuote(await getMongoDb(), user, new ObjectId(id), input);
  }, 201);
}

function parseId(id: string): ObjectId {
  if (!isObjectId(id)) throw new RfqApiError(400, "Invalid id");
  return new ObjectId(id);
}

export async function getRfqQuotes(request: Request, id: string) {
  return respond(async () => {
    const user = await authenticatedUser(request);
    const params = new URL(request.url).searchParams;
    for (const key of params.keys()) {
      if (!["limit", "cursor"].includes(key) || params.getAll(key).length !== 1) throw new RfqApiError(400, "Invalid query parameters");
    }
    const page = quotePageInput.parse({
      ...(params.has("limit") ? { limit: params.get("limit") } : {}),
      ...(params.has("cursor") ? { cursor: params.get("cursor") } : {}),
    });
    return listRfqQuotes(await getMongoDb(), user, parseId(id), page);
  });
}

export async function postSelectQuote(request: Request, id: string) {
  return respond(async () => {
    const user = await authenticatedUser(request);
    return selectRfqQuote(await getMongoDb(), user, parseId(id));
  });
}

export async function postSamplePlate(request: Request, id: string) {
  return respond(async () => {
    const user = await authenticatedUser(request);
    const input = await parseBody(request, sampleInput);
    return requestSamplePlate(await getMongoDb(), user, parseId(id), input);
  }, 201);
}

export async function patchSamplePlate(request: Request, id: string) {
  return respond(async () => {
    const user = await authenticatedUser(request);
    const input = await parseBody(request, sampleStatusInput);
    return updateSampleStatus(await getMongoDb(), user, parseId(id), input.status);
  });
}

export async function postCheckout(request: Request) {
  return respond(async () => {
    const user = await authenticatedUser(request);
    const input = await parseBody(request, checkoutInput);
    return checkout(await getMongoDb(), user, parseId(input.quote_id));
  });
}

export async function patchLinkedAccount(request: Request, id: string) {
  return respond(async () => {
    const user = await authenticatedUser(request);
    if (user.role !== "admin") throw new RfqApiError(403, "Admin access required");
    const input = await parseBody(request, linkedAccountInput);
    return setLinkedAccount(await getMongoDb(), parseId(id), input.account_id);
  });
}

export async function postPaymentWebhook(request: Request) {
  return respond(async () => {
    const secret = process.env["RAZORPAY_WEBHOOK_SECRET"]?.trim();
    if (!secret) throw new RfqApiError(503, "Payment webhook is not configured");
    const body = await readBody(request);
    if (!verifyPaymentSignature(body, request.headers.get("x-razorpay-signature"), secret)) {
      throw new RfqApiError(401, "Invalid webhook signature");
    }

    let payload: unknown;
    try { payload = JSON.parse(new TextDecoder().decode(body)); } catch { throw new RfqApiError(400, "Invalid JSON"); }
    return processPaymentEvent(await getMongoDb(), payload);
  });
}

async function authenticatedAdmin(request: Request) {
  const user = await authenticatedUser(request);
  if (user.role !== "admin") throw new RfqApiError(403, "Admin access required");
  return user;
}

export async function getCommissions(request: Request) {
  return respond(async () => {
    await authenticatedAdmin(request);
    const params = new URL(request.url).searchParams;
    const input: Record<string, string> = {};
    for (const [key, value] of params) {
      if (key in input) throw new RfqApiError(400, "Duplicate query parameter");
      input[key] = value;
    }
    return listCommissions(await getMongoDb(), commissionQuery.parse(input));
  });
}

export async function postSyncPayout(request: Request, id: string) {
  return respond(async () => {
    await authenticatedAdmin(request);
    return syncPayout(await getMongoDb(), parseId(id));
  });
}

export async function getPaymentSettings(request: Request) {
  return respond(async () => {
    await authenticatedAdmin(request);
    return getPaymentMode(await getMongoDb());
  });
}

export async function patchPaymentSettings(request: Request) {
  return respond(async () => {
    const admin = await authenticatedAdmin(request);
    const input = await parseBody(request, paymentModeInput);
    return setPaymentMode(await getMongoDb(), input.mode, new ObjectId(admin.id));
  });
}

export async function getManualCommissions(request: Request) {
  return respond(async () => {
    await authenticatedAdmin(request);
    const input: Record<string, string> = {};
    for (const [key, value] of new URL(request.url).searchParams) {
      if (key in input) throw new RfqApiError(400, "Duplicate query parameter");
      input[key] = value;
    }
    return listManualCommissions(await getMongoDb(), manualPageInput.parse(input));
  });
}

export async function postManualCommission(request: Request, id: string) {
  return respond(async () => {
    const admin = await authenticatedAdmin(request);
    const input = await parseBody(request, manualReferenceInput);
    return verifyManualCommission(await getMongoDb(), parseId(id), new ObjectId(admin.id), input.reference);
  });
}

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { inr } from "@/lib/pricing";
import { SESSION_TOKEN_KEY } from "@/hooks/use-session";

type Ledger = {
  totals: {
    gmv: number;
    platform_revenue: number;
    processed_refunds: number;
    pending_payouts: number;
    unknown_payouts: number;
    partial_refunds_requiring_reconciliation: number;
  };
  bookings: Array<{
    id: string;
    caterer_id: string;
    caterer_name: string | null;
    gross_amount: number;
    platform_commission_amount: number;
    caterer_net_amount: number;
    payment_status: string;
    booking_status: string;
    payout_status: string;
    payout_checked_at: string | null;
    created_at: string;
  }>;
  next_cursor: string | null;
};

async function adminRequest<T>(url: string, method = "GET", payload?: unknown): Promise<T> {
  const token = localStorage.getItem(SESSION_TOKEN_KEY);
  const response = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${token ?? ""}`,
      ...(payload === undefined ? {} : { "Content-Type": "application/json" }),
    },
    ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
  });
  const body: unknown = await response.json();
  if (!response.ok) {
    const message =
      typeof body === "object" && body !== null && "error" in body && typeof body.error === "string"
        ? body.error
        : "Request failed";
    throw new Error(message);
  }
  return body as T;
}

type ManualPage = {
  commissions: Array<{
    booking_id: string;
    rfq_id: string;
    caterer_name: string | null;
    caterer_id: string;
    gross_amount: number;
    commission_amount_paise: number;
    status: "PENDING" | "VERIFIED";
    payment_reference: string | null;
  }>;
  next_cursor: string | null;
};

function ManualPaymentSettings() {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<"PENDING" | "VERIFIED">("PENDING");
  const [cursor, setCursor] = useState("");
  const [references, setReferences] = useState<Record<string, string>>({});
  const mode = useQuery({
    queryKey: ["payment-mode"],
    queryFn: () => adminRequest<{ mode: "MANUAL" | "RAZORPAY" }>("/api/admin/payment-settings"),
  });
  const params = new URLSearchParams({ status });
  if (cursor) params.set("cursor", cursor);
  const commissions = useQuery({
    queryKey: ["manual-commissions", status, cursor],
    queryFn: () => adminRequest<ManualPage>(`/api/admin/manual-commissions?${params}`),
  });
  const changeMode = async (target: "MANUAL" | "RAZORPAY") => {
    if (
      !window.confirm(
        `Switch new checkouts to ${target === "MANUAL" ? "manual commission" : "Razorpay"}? Existing checkouts keep their original method.`,
      )
    )
      return;
    setBusy(true);
    try {
      await adminRequest("/api/admin/payment-settings", "PATCH", { mode: target });
      await qc.invalidateQueries({ queryKey: ["payment-mode"] });
      toast.success("Payment mode updated");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update payment mode");
    } finally {
      setBusy(false);
    }
  };
  const verify = async (item: ManualPage["commissions"][number]) => {
    const reference = references[item.booking_id]?.trim();
    if (!reference) {
      toast.error("Enter the verified commission payment reference");
      return;
    }
    if (
      !window.confirm(
        `Confirm that CaterX received and verified ${inr(item.commission_amount_paise / 100)} commission? This confirms the booking.`,
      )
    )
      return;
    setBusy(true);
    try {
      await adminRequest(`/api/admin/bookings/${item.booking_id}/manual-commission`, "POST", {
        reference,
      });
      await qc.invalidateQueries({ queryKey: ["manual-commissions"] });
      toast.success("Commission verified and booking confirmed");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not verify commission");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-4 rounded-lg border p-4">
      <h2 className="text-xl font-semibold">Payment mode</h2>
      <p className="text-sm text-muted-foreground">
        New checkouts use the selected mode. Existing checkouts keep their original method; Razorpay
        webhooks remain active.
      </p>
      {mode.isError && (
        <p role="alert" className="text-destructive">
          {mode.error.message}
        </p>
      )}
      {mode.isLoading && <p>Loading payment mode…</p>}
      {mode.data && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm">
            Current: {mode.data.mode === "MANUAL" ? "Manual commission" : "Razorpay"}
          </span>
          <Button
            size="sm"
            variant="outline"
            disabled={busy || mode.data.mode === "MANUAL"}
            onClick={() => void changeMode("MANUAL")}
          >
            Use manual
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={busy || mode.data.mode === "RAZORPAY"}
            onClick={() => void changeMode("RAZORPAY")}
          >
            Use Razorpay
          </Button>
        </div>
      )}
      <h3 className="font-semibold">Manual commissions</h3>
      <p className="text-sm text-muted-foreground">
        The customer pays the caterer directly. Verify the 10% commission before confirming the
        booking; the booking payment is not recorded as captured by CaterX.
      </p>
      <label className="text-sm">
        Status{" "}
        <select
          className="rounded-md border bg-background p-2"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value === "VERIFIED" ? "VERIFIED" : "PENDING");
            setCursor("");
          }}
        >
          <option value="PENDING">Awaiting verification</option>
          <option value="VERIFIED">Verified</option>
        </select>
      </label>
      {commissions.isError && (
        <p role="alert" className="text-destructive">
          {commissions.error.message}
        </p>
      )}
      {commissions.isLoading && <p>Loading manual commissions…</p>}
      {commissions.data?.commissions.map((item) => (
        <div key={item.booking_id} className="space-y-2 rounded-md border p-3 text-sm">
          <p>
            <b>{item.caterer_name ?? item.caterer_id}</b> · RFQ {item.rfq_id}
          </p>
          <p>
            Booking {inr(item.gross_amount)} · Commission {inr(item.commission_amount_paise / 100)}{" "}
            · {item.status}
          </p>
          {item.status === "PENDING" ? (
            <div className="flex flex-wrap gap-2">
              <Input
                className="max-w-sm"
                aria-label={`Commission reference for ${item.booking_id}`}
                placeholder="Verified payment reference"
                value={references[item.booking_id] ?? ""}
                onChange={(e) =>
                  setReferences((current) => ({ ...current, [item.booking_id]: e.target.value }))
                }
              />
              <Button size="sm" disabled={busy} onClick={() => void verify(item)}>
                Verify commission
              </Button>
            </div>
          ) : (
            <p>Reference: {item.payment_reference}</p>
          )}
        </div>
      ))}
      {commissions.data && commissions.data.commissions.length === 0 && (
        <p className="text-sm">No manual commissions found.</p>
      )}
      <div className="flex gap-2">
        <Button
          size="sm"
          variant="outline"
          disabled={!cursor || busy}
          onClick={() => setCursor("")}
        >
          First page
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={!commissions.data?.next_cursor || busy}
          onClick={() => setCursor(commissions.data?.next_cursor ?? "")}
        >
          Next page
        </Button>
      </div>
    </div>
  );
}

export function CommissionLedger() {
  const qc = useQueryClient();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [caterer, setCaterer] = useState("");
  const [status, setStatus] = useState("");
  const [cursor, setCursor] = useState("");
  const [syncing, setSyncing] = useState<string | null>(null);
  const params = new URLSearchParams();
  if (from) params.set("from", from);
  if (to) params.set("to", to);
  if (caterer.trim()) params.set("caterer_id", caterer.trim());
  if (status) params.set("payout_status", status);
  if (cursor) params.set("cursor", cursor);
  const query = params.toString();
  const ledger = useQuery({
    queryKey: ["commission-ledger", query],
    queryFn: () => adminRequest<Ledger>(`/api/admin/commissions?${query}`),
  });
  const refresh = async (id: string) => {
    setSyncing(id);
    try {
      await adminRequest(`/api/admin/bookings/${id}/sync-payout`, "POST");
      await qc.invalidateQueries({ queryKey: ["commission-ledger"] });
      toast.success("Payout status refreshed");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not refresh payout");
    } finally {
      setSyncing(null);
    }
  };
  const totals = ledger.data?.totals;
  return (
    <section className="mt-6 space-y-4">
      <ManualPaymentSettings />
      <h2 className="text-xl font-semibold">Commission ledger</h2>
      <p className="text-sm text-muted-foreground">
        Totals use captured bookings net of processed full refunds. Dates filter booking creation in
        UTC. Payout statuses are snapshots, not proof of settlement until marked settled.
      </p>
      <p className="text-sm text-muted-foreground">
        Payout release and refund controls are not yet available. External refunds require manual
        reconciliation.
      </p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="text-sm">
          From
          <Input
            type="date"
            value={from}
            onChange={(e) => {
              setFrom(e.target.value);
              setCursor("");
            }}
          />
        </label>
        <label className="text-sm">
          To
          <Input
            type="date"
            value={to}
            onChange={(e) => {
              setTo(e.target.value);
              setCursor("");
            }}
          />
        </label>
        <label className="text-sm">
          Caterer ID
          <Input
            value={caterer}
            onChange={(e) => {
              setCaterer(e.target.value);
              setCursor("");
            }}
            placeholder="Vendor ObjectId"
          />
        </label>
        <label className="text-sm">
          Payout status
          <select
            className="h-10 w-full rounded-md border bg-background px-3"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setCursor("");
            }}
          >
            <option value="">All statuses</option>
            {["UNKNOWN", "ON_HOLD", "PENDING", "SETTLED", "FAILED", "REVERSED"].map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </label>
      </div>
      {ledger.isError && (
        <p role="alert" className="text-sm text-destructive">
          {ledger.error.message}
        </p>
      )}
      {ledger.isLoading && <p>Loading ledger…</p>}
      {totals && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[
              ["Net GMV", totals.gmv],
              ["Net commission", totals.platform_revenue],
              ["Known pending payouts", totals.pending_payouts],
              ["Processed refunds", totals.processed_refunds],
            ].map(([label, amount]) => (
              <div key={label} className="rounded-lg border p-3">
                <p className="text-sm text-muted-foreground">{label}</p>
                <p className="font-semibold">{inr(Number(amount))}</p>
              </div>
            ))}
          </div>
          <p className="text-sm text-muted-foreground">
            Payout amount with unknown status: {inr(totals.unknown_payouts)}. Refresh individual
            rows to query Razorpay.{" "}
            {totals.partial_refunds_requiring_reconciliation > 0 &&
              `${totals.partial_refunds_requiring_reconciliation} partially refunded bookings require reconciliation and are excluded from net totals.`}
          </p>
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b">
                  <th className="p-3">Booking / caterer</th>
                  <th className="p-3">Gross</th>
                  <th className="p-3">Commission</th>
                  <th className="p-3">Caterer net</th>
                  <th className="p-3">Payment</th>
                  <th className="p-3">Payout snapshot</th>
                </tr>
              </thead>
              <tbody>
                {ledger.data?.bookings.map((row) => (
                  <tr key={row.id} className="border-b last:border-0">
                    <td className="p-3">
                      <div>{row.caterer_name ?? row.caterer_id}</div>
                      <div className="text-xs text-muted-foreground">{row.id}</div>
                    </td>
                    <td className="p-3">{inr(row.gross_amount)}</td>
                    <td className="p-3">{inr(row.platform_commission_amount)}</td>
                    <td className="p-3">{inr(row.caterer_net_amount)}</td>
                    <td className="p-3">{row.payment_status}</td>
                    <td className="p-3">
                      {row.payout_status}
                      <div className="text-xs text-muted-foreground">
                        {row.payout_checked_at
                          ? new Date(row.payout_checked_at).toLocaleString()
                          : "Not checked"}
                      </div>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={syncing !== null}
                        onClick={() => void refresh(row.id)}
                      >
                        {syncing === row.id ? "Refreshing…" : "Refresh"}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!ledger.data?.bookings.length && <p>No bookings match these filters.</p>}
          <div className="flex gap-2">
            <Button variant="outline" disabled={!cursor} onClick={() => setCursor("")}>
              First page
            </Button>
            <Button
              variant="outline"
              disabled={!ledger.data?.next_cursor}
              onClick={() => setCursor(ledger.data?.next_cursor ?? "")}
            >
              Next page
            </Button>
          </div>
        </>
      )}
    </section>
  );
}

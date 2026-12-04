"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { cn } from "@/lib/format";
import { createCouponAction, setCouponActiveAction } from "@/modules/commerce/actions";
import type { CommerceErrorCode, CouponRuleError } from "@/modules/commerce/types";

// The two interactive bits of the admin coupons page. The page itself is a server component.

const RULE_MESSAGES: Record<CouponRuleError, string> = {
  bad_code: "The code must be 4 to 20 letters or digits.",
  bad_percent: "A percent discount must be between 1 and 90.",
  bad_fixed: "A fixed discount must be at least ₹1.",
  fixed_too_high: "That discount would leave less than ₹1 to pay on this product.",
  unknown_product: "That course or bundle doesn't exist.",
  ends_in_past: "The last day must be today or later.",
  bad_max_uses: "Max uses must be at least 1, or left empty.",
};
const CODE_MESSAGES: Partial<Record<CommerceErrorCode, string>> = {
  duplicate_code: "A coupon with this code already exists.",
  forbidden: "Only admins can manage coupons.",
};
const GENERIC = "Could not save the coupon. Check the fields and try again.";

export type ProductOption = { value: string; label: string };

const field =
  "min-h-11 w-full min-w-0 rounded-xl border-[1.5px] border-line bg-paper px-3.5 text-[15px] text-ink outline-none focus:border-brand-600 focus:shadow-focus";
const labelText = "mb-1.5 block text-xs font-bold tracking-wider text-slate-600 uppercase";

/** Today in India time as YYYY-MM-DD, for the date field's minimum. */
const todayIst = () => new Date(Date.now() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);

export function CreateCouponForm({ products }: { products: ProductOption[] }) {
  const router = useRouter();
  const [kind, setKind] = useState<"percent" | "fixed">("percent");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  async function submit(form: HTMLFormElement) {
    const data = new FormData(form);
    const maxUses = String(data.get("maxUses") ?? "").trim();
    setPending(true);
    setError(null);
    setSaved(null);
    try {
      const result = await createCouponAction({
        code: String(data.get("code") ?? ""),
        kind,
        value: Number(data.get("value")),
        product: String(data.get("product") ?? ""),
        endsOn: String(data.get("endsOn") ?? ""),
        maxUses: maxUses === "" ? null : Number(maxUses),
        oncePerLearner: data.get("oncePerLearner") === "on",
      });
      if (result.ok) {
        setSaved(`Coupon ${result.coupon.code} created.`);
        form.reset();
        setKind("percent");
        router.refresh();
      } else {
        const reason = result.reason as CouponRuleError | undefined; // a coupon create only returns coupon reasons
        setError((reason && RULE_MESSAGES[reason]) ?? CODE_MESSAGES[result.code] ?? GENERIC);
      }
    } catch {
      setError(GENERIC);
    } finally {
      setPending(false);
    }
  }

  return (
    <form
      data-testid="coupon-form"
      className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
      onSubmit={(e) => {
        e.preventDefault();
        void submit(e.currentTarget);
      }}
    >
      <label>
        <span className={labelText}>Code</span>
        <input
          name="code"
          required
          maxLength={20}
          autoComplete="off"
          placeholder="DIWALI25"
          className={cn(field, "uppercase placeholder:normal-case")}
        />
      </label>
      <fieldset>
        <legend className={labelText}>Discount</legend>
        <div className="flex gap-2">
          <select
            aria-label="Discount type"
            value={kind}
            onChange={(e) => setKind(e.target.value === "fixed" ? "fixed" : "percent")}
            className={cn(field, "w-auto shrink-0")}
          >
            <option value="percent">%</option>
            <option value="fixed">₹</option>
          </select>
          <input
            name="value"
            type="number"
            required
            min={1}
            max={kind === "percent" ? 90 : undefined}
            step={1}
            inputMode="numeric"
            aria-label={kind === "percent" ? "Percent off" : "Rupees off"}
            placeholder={kind === "percent" ? "1–90" : "Rupees"}
            className={field}
          />
        </div>
      </fieldset>
      <label>
        <span className={labelText}>Works on</span>
        <select name="product" defaultValue="" className={field}>
          <option value="">Any course or bundle</option>
          {products.map((p) => (
            <option key={p.value} value={p.value}>
              {p.label}
            </option>
          ))}
        </select>
      </label>
      <label>
        <span className={labelText}>Last day (India time)</span>
        <input name="endsOn" type="date" required min={todayIst()} className={field} />
      </label>
      <label>
        <span className={labelText}>Max uses (optional)</span>
        <input
          name="maxUses"
          type="number"
          min={1}
          step={1}
          inputMode="numeric"
          placeholder="No limit"
          className={field}
        />
      </label>
      <label className="flex min-h-11 cursor-pointer items-start gap-3 sm:col-span-2 lg:col-span-2">
        <input type="checkbox" name="oncePerLearner" className="mt-1 size-4 shrink-0 accent-brand-600" />
        <span>
          <span className="block text-sm font-bold text-ink">Once per person</span>
          <span className="block text-[13px] text-slate-600">
            Anyone with the code can use it, but each learner only once. Good for a session where you don&apos;t know
            how many will join.
          </span>
        </span>
      </label>
      <div className="flex flex-col justify-end gap-2">
        <button
          type="submit"
          disabled={pending}
          className="inline-flex min-h-11 items-center justify-center rounded-full bg-ink px-5 text-sm font-semibold text-white transition-colors hover:bg-brand-950 disabled:opacity-45"
        >
          {pending ? "Saving…" : "Create coupon"}
        </button>
      </div>
      {(error || saved) && (
        <p
          role={error ? "alert" : "status"}
          data-testid="coupon-form-message"
          className={cn("text-sm font-medium sm:col-span-2 lg:col-span-3", error ? "text-danger" : "text-success")}
        >
          {error ?? saved}
        </p>
      )}
    </form>
  );
}

/** Switches a coupon on or off. The list reloads from the server afterwards, so it always shows the saved value. */
export function CouponActiveToggle({ couponId, active, code }: { couponId: string; active: boolean; code: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);

  async function toggle() {
    setPending(true);
    setError(false);
    try {
      const result = await setCouponActiveAction({ couponId, active: !active });
      if (result.ok) router.refresh();
      else setError(true);
    } catch {
      setError(true);
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex flex-col items-start gap-1">
      <button
        type="button"
        role="switch"
        aria-checked={active}
        aria-label={`${code} active`}
        data-testid="coupon-active"
        disabled={pending}
        onClick={() => void toggle()}
        className={cn(
          "inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-xs font-bold ring-1 transition-colors disabled:opacity-45",
          active ? "bg-success-50 text-success ring-success/30" : "bg-slate-100 text-slate-700 ring-slate-200",
        )}
      >
        <span aria-hidden className={cn("size-2 rounded-full", active ? "bg-success" : "bg-slate-400")} />
        {active ? "Active" : "Off"}
      </button>
      {error && (
        <p role="alert" className="text-xs font-medium text-danger">
          Could not change it. Try again.
        </p>
      )}
    </div>
  );
}

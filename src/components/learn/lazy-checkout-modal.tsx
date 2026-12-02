"use client";

import { useEffect, useRef, useState, type ComponentProps } from "react";
import type { CheckoutModal as CheckoutModalComponent } from "./checkout-modal";

type CheckoutModalType = typeof CheckoutModalComponent;

// One shared download for every card on the page.
let loaded: CheckoutModalType | null = null;
let loading: Promise<CheckoutModalType> | null = null;
function loadCheckout(): Promise<CheckoutModalType> {
  loading ??= import("./checkout-modal").then(
    (mod) => (loaded = mod.CheckoutModal),
    (err: unknown) => {
      loading = null; // a failed download (offline) is tried again on the next tap
      throw err;
    },
  );
  return loading;
}

/**
 * The checkout (OTP step, bot check, payment client) is the biggest client component on the course pages but is only
 * used after "Buy now". It is kept out of the first load and fetched once the browser is idle, so it is ready by the
 * time someone taps (a tap before that fetches it at once).
 *
 * No next/dynamic on purpose: that suspends, and React holds a Suspense reveal for up to 300ms, which made the modal
 * open noticeably later. Here the loaded component is plain state, so once it is fetched the modal opens on the same
 * render as the tap, and it stays mounted, so the close animation still plays.
 */
export function LazyCheckoutModal(props: ComponentProps<CheckoutModalType>) {
  const [Modal, setModal] = useState<CheckoutModalType | null>(() => loaded);
  const wanted = props.product !== null;
  const onClose = useRef(props.onClose);
  useEffect(() => {
    onClose.current = props.onClose;
  });

  useEffect(() => {
    if (Modal) return;
    let cancelled = false;
    const load = () => {
      loadCheckout().then(
        (component) => {
          if (!cancelled) setModal(() => component);
        },
        () => {
          // The download failed (offline): reset the caller's "buying" state, so the next tap tries again.
          if (!cancelled && wanted) onClose.current();
        },
      );
    };
    if (wanted) {
      load();
      return () => {
        cancelled = true;
      };
    }
    if (typeof window.requestIdleCallback === "function") {
      const id = window.requestIdleCallback(load, { timeout: 4000 });
      return () => {
        cancelled = true;
        window.cancelIdleCallback(id);
      };
    }
    const timer = setTimeout(load, 2000); // Safari has no requestIdleCallback
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [Modal, wanted]);

  return Modal ? <Modal {...props} /> : null;
}

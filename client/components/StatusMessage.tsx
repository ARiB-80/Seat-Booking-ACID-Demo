"use client";
// components/StatusMessage.tsx
// Shows the result of the last action: success, error or plain info.
import { MdCheckCircle, MdClose, MdErrorOutline, MdInfoOutline } from "react-icons/md";
import type { StatusInfo } from "@/lib/types";
import styles from "./StatusMessage.module.css";

interface StatusMessageProps {
  status: StatusInfo | null;
  onDismiss: () => void;
}

const ICONS = {
  success: MdCheckCircle,
  error: MdErrorOutline,
  info: MdInfoOutline,
};

export default function StatusMessage({ status, onDismiss }: StatusMessageProps) {
  const Icon = status ? ICONS[status.kind] : null;

  // The live region always exists so screen readers announce new messages.
  return (
    <div role="status" aria-live="polite" className={styles.region}>
      {status && Icon && (
        <div className={`${styles.message} ${styles[status.kind]}`}>
          <Icon aria-hidden="true" className={styles.icon} />
          <p className={styles.text}>{status.text}</p>
          <button type="button" className={styles.dismiss} onClick={onDismiss} aria-label="Dismiss message">
            <MdClose aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}

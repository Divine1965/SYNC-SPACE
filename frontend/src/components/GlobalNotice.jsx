import { useEffect } from 'react';
import { CheckCircle2, X, XCircle } from 'lucide-react';
import useAppStore from '../store/useAppStore.js';

export default function GlobalNotice() {
  const notification = useAppStore((state) => state.notification);
  const clearNotification = useAppStore((state) => state.clearNotification);

  useEffect(() => {
    if (!notification) {
      return undefined;
    }
    const timer = setTimeout(clearNotification, 6000);
    return () => clearTimeout(timer);
  }, [clearNotification, notification]);

  if (!notification) {
    return null;
  }

  const isError = notification.type === 'error';
  const Icon = isError ? XCircle : CheckCircle2;

  return (
    <div
      className={`global-notice${isError ? ' global-notice-error' : ''}`}
      role={isError ? 'alert' : 'status'}
      aria-live={isError ? 'assertive' : 'polite'}
    >
      <Icon size={17} />
      <span>{notification.message}</span>
      <button type="button" aria-label="Dismiss message" onClick={clearNotification}>
        <X size={15} />
      </button>
    </div>
  );
}

import { AlertCircle } from 'lucide-react';

export default function ErrorMessage({ title = 'Something went wrong', message = 'Please try again in a moment.' }) {
  return (
    <div className="notice" role="alert">
      <AlertCircle size={16} style={{ flex: '0 0 auto', marginTop: 1 }} />
      <span><strong>{title}.</strong> {message}</span>
    </div>
  );
}


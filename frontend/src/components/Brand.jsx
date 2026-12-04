import { Link } from 'react-router-dom';
import { PanelsTopLeft } from 'lucide-react';

export default function Brand() {
  return (
    <Link className="brand" to="/" aria-label="SyncSpace home">
      <span className="brand-mark"><PanelsTopLeft size={18} strokeWidth={2.2} /></span>
      <span className="font-semibold text-ink">syncspace</span>
    </Link>
  );
}


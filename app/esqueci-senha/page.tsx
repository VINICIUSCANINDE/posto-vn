import { ForgotForm } from '../auth-screens';
import { emailReady } from '../../lib/email';

export const dynamic = 'force-dynamic';

export default function Page() {
  return <ForgotForm emailReady={emailReady()} />;
}

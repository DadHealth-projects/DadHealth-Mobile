import InlineFormError from './InlineFormError';
import { useNetworkStatus } from '../contexts/NetworkContext';

export default function GlobalErrorToastReporter({ message, modalTitle }: { modalTitle?: string; message?: string | null }) {
  const { isOffline } = useNetworkStatus();

  return <InlineFormError modalTitle={modalTitle} message={isOffline ? null : message} />;
}

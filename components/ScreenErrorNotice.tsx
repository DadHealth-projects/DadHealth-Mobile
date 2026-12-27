import InlineFormError from './InlineFormError';
import { useNetworkStatus } from '../contexts/NetworkContext';

/** Preserve load recovery in place and suppress redundant connectivity errors. */
export default function ScreenErrorNotice({ message, modalTitle, onDismissed }: { onDismissed?: () => void; modalTitle?: string; message: string | null | undefined }) {
  const { isOffline } = useNetworkStatus();

  return <InlineFormError onDismissed={onDismissed} modalTitle={modalTitle} message={isOffline ? null : message} />;
}

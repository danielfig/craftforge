import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { JoinRealmModal, JoinRealmModalProps } from '../JoinRealmModal';
import { RealmInvitePayload } from '../../utils/realmInvite';

function renderJoinModal(overrides: Partial<JoinRealmModalProps> = {}) {
  const invite: RealmInvitePayload = {
    realmName: 'DRAGONKEEP',
    realmCode: 'creeper42',
    inviterName: 'Alice',
  };
  const props: JoinRealmModalProps = {
    invite,
    currentRealmName: 'FAMILY-CRAFT',
    onAccept: vi.fn(),
    onDismiss: vi.fn(),
    ...overrides,
  };
  const user = userEvent.setup();
  const view = render(<JoinRealmModal {...props} />);
  return { user, props, ...view };
}

describe('JoinRealmModal', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders invite details with inviter name, realm name, and different-realm instructions', () => {
    renderJoinModal({
      invite: { realmName: 'NETHERFORT', realmCode: 'blaze99', inviterName: 'BuilderBob' },
      currentRealmName: 'FAMILY-CRAFT',
    });

    const dialog = screen.getByRole('dialog', { name: 'Realm Invitation' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(screen.getByText('BuilderBob')).toBeInTheDocument();
    expect(screen.getByText(/invited you to join their CraftForge Realm/i)).toBeInTheDocument();
    expect(screen.getAllByText('NETHERFORT').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/Realm Code included in invite link/i)).toBeInTheDocument();
    expect(screen.getByText(/enter your Crafter Name/i)).toBeInTheDocument();
  });

  it('uses fallback text when inviterName is missing and hides different-realm hint when already in same realm', () => {
    renderJoinModal({
      invite: { realmName: 'DRAGONKEEP', realmCode: 'torch77' },
      currentRealmName: 'DRAGONKEEP',
    });

    expect(screen.getByText('A fellow crafter')).toBeInTheDocument();
    expect(screen.getByText('DRAGONKEEP')).toBeInTheDocument();
    expect(screen.queryByText(/enter your Crafter Name/i)).not.toBeInTheDocument();
  });

  it('calls onAccept with the invite payload when clicking Join Realm', async () => {
    const invite: RealmInvitePayload = {
      realmName: 'EMERALDVAULT',
      realmCode: 'pickaxe12',
      inviterName: 'Cara',
    };
    const onAccept = vi.fn();
    const { user } = renderJoinModal({ invite, onAccept });

    await user.click(screen.getByRole('button', { name: /Join Realm!/i }));
    expect(onAccept).toHaveBeenCalledTimes(1);
    expect(onAccept).toHaveBeenCalledWith(invite);
  });

  it('calls onDismiss when clicking Cancel, the close X button, or the backdrop, but not when clicking inside the panel', async () => {
    const onDismiss = vi.fn();
    const { user } = renderJoinModal({ onDismiss });

    // Clicking inside the dialog content should not dismiss
    await user.click(screen.getByText(/Realm Invitation!/i));
    expect(onDismiss).not.toHaveBeenCalled();

    // Cancel button dismisses
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onDismiss).toHaveBeenCalledTimes(1);

    // X button dismisses
    await user.click(screen.getByRole('button', { name: 'Dismiss invitation' }));
    expect(onDismiss).toHaveBeenCalledTimes(2);

    // Backdrop dismisses
    await user.click(screen.getByRole('dialog', { name: 'Realm Invitation' }));
    expect(onDismiss).toHaveBeenCalledTimes(3);
  });
});

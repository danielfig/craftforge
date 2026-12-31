import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ProfileGate, ProfileGateProps } from '../ProfileGate';
import { AVATARS } from '../../assets/textures';

function renderProfileGate(overrides: Partial<ProfileGateProps> = {}) {
  const defaultProps: ProfileGateProps = {
    realmName: 'DRAGONKEEP',
    realmPassword: 'creeper42',
    syncStatus: { state: 'local', message: 'Local Mode', lastSyncedAt: null },
    onOpenRealmInvite: vi.fn(),
    onLogin: vi.fn().mockResolvedValue({ ok: true }),
    ...overrides,
  };
  const user = userEvent.setup();
  const view = render(<ProfileGate {...defaultProps} />);
  return { user, props: defaultProps, ...view };
}

describe('ProfileGate', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders the title header, login form, realm bar, and offline local status', () => {
    renderProfileGate({
      realmName: 'MYREALM',
      realmPassword: 'secret99',
      syncStatus: { state: 'local', message: 'Local Mode', lastSyncedAt: null },
    });

    expect(screen.getByRole('heading', { name: 'CRAFTFORGE' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'CRAFTER LOGIN' })).toBeInTheDocument();
    expect(screen.getByLabelText(/Crafter Name/i)).toHaveValue('');
    expect(screen.getByLabelText(/3-Digit PIN/i)).toHaveValue('');
    expect(screen.getByLabelText(/REALM NAME/i)).toHaveValue('MYREALM');
    expect(screen.getByLabelText(/REALM CODE \(PASSWORD\)/i)).toHaveValue('secret99');
    expect(screen.getByText('Local Mode')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /JOIN REALM & PLAY/i })).toBeInTheDocument();
  });

  it('cycles splash text when clicking the splash button', async () => {
    const { user } = renderProfileGate();

    const splashBtn = screen.getByTitle('Tap for another splash!');
    expect(splashBtn).toHaveTextContent('100% Blocky!');

    await user.click(splashBtn);
    expect(splashBtn).toHaveTextContent('Rate 0 to 10!');

    await user.click(splashBtn);
    expect(splashBtn).toHaveTextContent('Craft & Share!');
  });

  it('cycles avatars forward, backward, and by tapping the portrait and submits the chosen avatarId', async () => {
    const onLogin = vi.fn().mockResolvedValue({ ok: true });
    const { user } = renderProfileGate({ onLogin });

    // Start at index 0 -> Next -> index 1 -> Portrait click -> index 2 -> Prev -> index 1
    await user.click(screen.getByRole('button', { name: 'Next avatar' }));
    await user.click(screen.getByRole('button', { name: 'Cycle avatar' }));
    await user.click(screen.getByRole('button', { name: 'Previous avatar' }));

    await user.type(screen.getByLabelText(/Crafter Name/i), '  Alex  ');
    await user.type(screen.getByLabelText(/3-Digit PIN/i), '742');
    await user.click(screen.getByRole('button', { name: /JOIN REALM & PLAY/i }));

    await waitFor(() => {
      expect(onLogin).toHaveBeenCalledTimes(1);
    });
    expect(onLogin).toHaveBeenCalledWith({
      name: 'Alex',
      pin: '742',
      avatarId: AVATARS[1]?.id ?? 'knight',
      realmName: 'DRAGONKEEP',
      realmPassword: 'creeper42',
    });
  });

  it('wraps around to the last avatar when pressing Previous from the first avatar', async () => {
    const onLogin = vi.fn().mockResolvedValue({ ok: true });
    const { user } = renderProfileGate({ onLogin });

    await user.click(screen.getByRole('button', { name: 'Previous avatar' }));
    await user.type(screen.getByLabelText(/Crafter Name/i), 'Steve');
    await user.type(screen.getByLabelText(/3-Digit PIN/i), '123');
    await user.click(screen.getByRole('button', { name: /JOIN REALM & PLAY/i }));

    await waitFor(() => {
      expect(onLogin).toHaveBeenCalledWith(
        expect.objectContaining({
          avatarId: AVATARS[AVATARS.length - 1]?.id ?? 'knight',
        })
      );
    });
  });

  it('rejects empty and whitespace-only crafter names without calling onLogin', async () => {
    const onLogin = vi.fn();
    const { user } = renderProfileGate({ onLogin });

    await user.click(screen.getByRole('button', { name: /JOIN REALM & PLAY/i }));
    expect(screen.getByRole('alert')).toHaveTextContent('Please enter your Crafter Name!');
    expect(onLogin).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText(/Crafter Name/i), '    ');
    await user.type(screen.getByLabelText(/3-Digit PIN/i), '123');
    await user.click(screen.getByRole('button', { name: /JOIN REALM & PLAY/i }));

    expect(screen.getByRole('alert')).toHaveTextContent('Please enter your Crafter Name!');
    expect(onLogin).not.toHaveBeenCalled();
  });

  it('strips non-digits from PIN, enforces 3 digits, and toggles PIN visibility', async () => {
    const onLogin = vi.fn();
    const { user } = renderProfileGate({ onLogin });

    const pinInput = screen.getByLabelText(/3-Digit PIN/i);
    expect(pinInput).toHaveAttribute('type', 'password');

    await user.click(screen.getByRole('button', { name: 'Show PIN' }));
    expect(pinInput).toHaveAttribute('type', 'text');

    await user.click(screen.getByRole('button', { name: 'Hide PIN' }));
    expect(pinInput).toHaveAttribute('type', 'password');

    await user.type(screen.getByLabelText(/Crafter Name/i), 'Kiddo');
    await user.type(pinInput, 'a1b2');
    expect(pinInput).toHaveValue('12');

    await user.click(screen.getByRole('button', { name: /JOIN REALM & PLAY/i }));
    expect(screen.getByRole('alert')).toHaveTextContent('Please enter a 3-digit PIN');
    expect(onLogin).not.toHaveBeenCalled();

    // Typing clears error and caps at 3 digits
    await user.type(pinInput, '345');
    expect(pinInput).toHaveValue('123');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('sanitizes Realm Name, strips spaces from Realm Code, toggles Realm Code visibility, and validates both', async () => {
    const onLogin = vi.fn();
    const { user } = renderProfileGate({
      realmName: '',
      realmPassword: '',
      onLogin,
    });

    const nameInput = screen.getByLabelText(/Crafter Name/i);
    const pinInput = screen.getByLabelText(/3-Digit PIN/i);
    const realmNameInput = screen.getByLabelText(/REALM NAME/i);
    const realmCodeInput = screen.getByLabelText(/REALM CODE \(PASSWORD\)/i);

    await user.type(nameInput, 'Dad');
    await user.type(pinInput, '007');

    // Empty realm name fails validation
    await user.click(screen.getByRole('button', { name: /JOIN REALM & PLAY/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/Realm Name/i);
    expect(onLogin).not.toHaveBeenCalled();

    // Realm name auto-sanitizes to uppercase without spaces/symbols
    await user.type(realmNameInput, 'ab');
    expect(realmNameInput).toHaveValue('AB');
    await user.click(screen.getByRole('button', { name: /JOIN REALM & PLAY/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/3–20 characters/i);

    await user.clear(realmNameInput);
    await user.type(realmNameInput, 'my realm!1');
    expect(realmNameInput).toHaveValue('MYREALM1');

    // Short realm code fails validation
    expect(realmCodeInput).toHaveAttribute('type', 'password');
    await user.click(screen.getByRole('button', { name: 'Show Realm Code' }));
    expect(realmCodeInput).toHaveAttribute('type', 'text');

    await user.type(realmCodeInput, 'a b');
    expect(realmCodeInput).toHaveValue('ab');
    await user.click(screen.getByRole('button', { name: /JOIN REALM & PLAY/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/4–24 characters/i);
    expect(onLogin).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Hide Realm Code' }));
    expect(realmCodeInput).toHaveAttribute('type', 'password');
  });

  it('shows submitting state while onLogin is in flight and prevents duplicate submissions', async () => {
    let resolveLogin!: (res: { ok: boolean; error?: string }) => void;
    const onLogin = vi.fn(
      () =>
        new Promise<{ ok: boolean; error?: string }>((resolve) => {
          resolveLogin = resolve;
        })
    );
    const { user } = renderProfileGate({ onLogin });

    await user.type(screen.getByLabelText(/Crafter Name/i), 'Builder');
    await user.type(screen.getByLabelText(/3-Digit PIN/i), '555');

    const submitBtn = screen.getByRole('button', { name: /JOIN REALM & PLAY/i });
    await user.click(submitBtn);

    expect(screen.getByRole('button', { name: /JOINING REALM/i })).toBeDisabled();
    expect(onLogin).toHaveBeenCalledTimes(1);

    resolveLogin({ ok: true });
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /JOIN REALM & PLAY/i })).toBeEnabled();
    });
  });

  it('displays error messages returned by onLogin or thrown as exceptions', async () => {
    const onLogin = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, error: 'Wrong 3-digit PIN for Dad!' })
      .mockResolvedValueOnce({ ok: false })
      .mockRejectedValueOnce(new Error('Network offline'));

    const { user } = renderProfileGate({ onLogin });

    await user.type(screen.getByLabelText(/Crafter Name/i), 'Dad');
    await user.type(screen.getByLabelText(/3-Digit PIN/i), '999');

    // Explicit error
    await user.click(screen.getByRole('button', { name: /JOIN REALM & PLAY/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Wrong 3-digit PIN for Dad!');

    // Fallback error when error string omitted
    await user.click(screen.getByRole('button', { name: /JOIN REALM & PLAY/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/Login failed/i);

    // Rejected promise
    await user.click(screen.getByRole('button', { name: /JOIN REALM & PLAY/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Network offline');
  });

  it('syncs updated realmName and realmPassword props into the form inputs', () => {
    const { rerender, props } = renderProfileGate({
      realmName: 'OLDREALM',
      realmPassword: 'oldpassword',
    });

    expect(screen.getByLabelText(/REALM NAME/i)).toHaveValue('OLDREALM');
    expect(screen.getByLabelText(/REALM CODE \(PASSWORD\)/i)).toHaveValue('oldpassword');

    rerender(
      <ProfileGate
        {...props}
        realmName="NEWREALM"
        realmPassword="newpassword"
        syncStatus={{ state: 'synced', message: 'Synced (NEWREALM)', lastSyncedAt: Date.now() }}
      />
    );

    expect(screen.getByLabelText(/REALM NAME/i)).toHaveValue('NEWREALM');
    expect(screen.getByLabelText(/REALM CODE \(PASSWORD\)/i)).toHaveValue('newpassword');
    expect(screen.getByText('Synced (NEWREALM)')).toBeInTheDocument();
  });

  it('opens Create New Realm and Email Invite modals via callbacks', async () => {
    const onOpenRealmInvite = vi.fn();
    const { user } = renderProfileGate({ onOpenRealmInvite });

    await user.click(screen.getByRole('button', { name: /Create New Realm/i }));
    expect(onOpenRealmInvite).toHaveBeenCalledWith('create');

    await user.click(screen.getByRole('button', { name: /Email Invite/i }));
    expect(onOpenRealmInvite).toHaveBeenCalledWith('invite');
  });

  it('renders sync status message for syncing and error states', () => {
    const { rerender, props } = renderProfileGate({
      syncStatus: { state: 'syncing', message: 'Connecting to CraftForge Cloud...', lastSyncedAt: null },
    });
    expect(screen.getByText('Connecting to CraftForge Cloud...')).toBeInTheDocument();

    rerender(
      <ProfileGate
        {...props}
        syncStatus={{ state: 'error', message: 'Firestore unreachable', lastSyncedAt: null }}
      />
    );
    expect(screen.getByText('Firestore unreachable')).toBeInTheDocument();
  });
});

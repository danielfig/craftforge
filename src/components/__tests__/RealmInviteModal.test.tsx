import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, act, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RealmInviteModal, RealmInviteModalProps } from '../RealmInviteModal';

function renderRealmInviteModal(overrides: Partial<RealmInviteModalProps> = {}) {
  const props: RealmInviteModalProps = {
    initialTab: 'create',
    currentRealmName: 'DRAGONKEEP',
    currentRealmCode: 'creeper42',
    inviterName: 'Alice',
    onCreateRealm: vi.fn().mockResolvedValue({ ok: true }),
    onClose: vi.fn(),
    ...overrides,
  };
  const user = userEvent.setup();
  const view = render(<RealmInviteModal {...props} />);
  return { user, props, ...view };
}

describe('RealmInviteModal', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('switches between Create Realm and Email Invite tabs and closes via close button or backdrop', async () => {
    const onClose = vi.fn();
    const { user } = renderRealmInviteModal({ initialTab: 'create', onClose });

    const createTab = screen.getByRole('tab', { name: /Create Realm/i });
    const inviteTab = screen.getByRole('tab', { name: /Email Invite/i });

    expect(createTab).toHaveAttribute('aria-selected', 'true');
    expect(inviteTab).toHaveAttribute('aria-selected', 'false');

    await user.click(inviteTab);
    expect(createTab).toHaveAttribute('aria-selected', 'false');
    expect(inviteTab).toHaveAttribute('aria-selected', 'true');

    // Clicking modal heading does not close
    await user.click(screen.getByRole('heading', { name: /Realms/i }));
    expect(onClose).not.toHaveBeenCalled();

    // Clicking X button closes
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(1);

    // Clicking backdrop closes
    await user.click(screen.getByRole('dialog', { name: 'Create or Share Realm' }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('validates Realm Name and Realm Code before calling onCreateRealm', async () => {
    const onCreateRealm = vi.fn();
    const { user } = renderRealmInviteModal({ initialTab: 'create', onCreateRealm });

    const submitBtn = screen.getByRole('button', { name: /Create Realm & Get Invite/i });

    // Empty name
    await user.click(submitBtn);
    expect(screen.getByText(/Please enter a Realm Name/i)).toBeInTheDocument();
    expect(onCreateRealm).not.toHaveBeenCalled();

    // Short name
    const nameInput = screen.getByLabelText(/^Realm Name$/i);
    await user.type(nameInput, 'ab');
    expect(nameInput).toHaveValue('AB');
    await user.click(submitBtn);
    expect(screen.getByText(/Realm Name must be 3–20 characters/i)).toBeInTheDocument();

    // Valid name, short password
    await user.clear(nameInput);
    await user.type(nameInput, 'nether fort!');
    expect(nameInput).toHaveValue('NETHERFORT');

    const codeInput = screen.getByLabelText(/Realm Code \(Password\)/i);
    await user.type(codeInput, 'a b');
    expect(codeInput).toHaveValue('ab');
    await user.click(submitBtn);
    expect(screen.getByText(/Realm Code must be 4–24 characters/i)).toBeInTheDocument();
    expect(onCreateRealm).not.toHaveBeenCalled();
  });

  it('generates random Realm Name and Realm Code, toggles password visibility, and creates a realm', async () => {
    const onCreateRealm = vi.fn().mockResolvedValue({ ok: true });
    const { user } = renderRealmInviteModal({ initialTab: 'create', onCreateRealm });

    const nameInput = screen.getByLabelText(/^Realm Name$/i) as HTMLInputElement;
    const codeInput = screen.getByLabelText(/Realm Code \(Password\)/i) as HTMLInputElement;

    // Default showNewCode is true
    expect(codeInput).toHaveAttribute('type', 'text');
    await user.click(screen.getByTitle('Hide Realm Code'));
    expect(codeInput).toHaveAttribute('type', 'password');
    await user.click(screen.getByTitle('Show Realm Code'));
    expect(codeInput).toHaveAttribute('type', 'text');

    // Generate random values
    await user.click(screen.getByTitle('Generate a random Realm Name'));
    await user.click(screen.getByTitle('Generate a random Realm Code'));

    expect(nameInput.value.length).toBeGreaterThanOrEqual(3);
    expect(codeInput.value.length).toBeGreaterThanOrEqual(4);

    const expectedName = nameInput.value;
    const expectedCode = codeInput.value;

    await user.click(screen.getByRole('button', { name: /Create Realm & Get Invite/i }));

    await waitFor(() => {
      expect(onCreateRealm).toHaveBeenCalledWith({
        realmName: expectedName,
        realmCode: expectedCode,
      });
    });

    // Switches to invite tab and shows success banner with newly created credentials
    expect(screen.getByRole('tab', { name: /Email Invite/i })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    expect(
      screen.getByText(new RegExp(`Realm "${expectedName}" created & saved to cloud!`))
    ).toBeInTheDocument();
    expect(screen.getByText(expectedCode)).toBeInTheDocument();
  });

  it('shows server error and stays on Create tab when onCreateRealm returns ok: false', async () => {
    let resolveCreate!: (res: { ok: boolean; error?: string }) => void;
    const onCreateRealm = vi.fn(
      () =>
        new Promise<{ ok: boolean; error?: string }>((resolve) => {
          resolveCreate = resolve;
        })
    );
    const { user } = renderRealmInviteModal({ initialTab: 'create', onCreateRealm });

    await user.type(screen.getByLabelText(/^Realm Name$/i), 'CASTLE99');
    await user.type(screen.getByLabelText(/Realm Code \(Password\)/i), 'diamond9');
    await user.click(screen.getByRole('button', { name: /Create Realm & Get Invite/i }));

    expect(screen.getByRole('button', { name: /SAVING REALM/i })).toBeDisabled();

    resolveCreate({ ok: false, error: 'Realm already exists!' });

    expect(await screen.findByText(/Realm already exists!/i)).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Create Realm/i })).toHaveAttribute(
      'aria-selected',
      'true'
    );
  });

  it('masks Realm Code by default on Invite tab, toggles reveal, and updates email preview with personal note', async () => {
    const { user } = renderRealmInviteModal({
      initialTab: 'invite',
      currentRealmName: 'SKYFORGE',
      currentRealmCode: 'obsidian77',
      inviterName: 'Alice',
    });

    expect(screen.getByText('SKYFORGE')).toBeInTheDocument();
    expect(screen.getByText('••••••••')).toBeInTheDocument();
    expect(screen.queryByText('obsidian77')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Show' }));
    expect(screen.getByText('obsidian77')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Hide' }));
    expect(screen.getByText('••••••••')).toBeInTheDocument();

    const preview = screen.getByLabelText('Email Preview');
    expect(preview).toHaveTextContent('Join my CraftForge Realm: SKYFORGE!');
    expect(preview).toHaveTextContent('Alice invited you');
    expect(preview).toHaveTextContent('#join=');

    await user.type(screen.getByLabelText(/Personal Note/i), 'Come see my diamond spear!');
    expect(preview).toHaveTextContent('"Come see my diamond spear!"');
  });

  it('disables invite actions and shows warning when Realm Code is not set', () => {
    renderRealmInviteModal({
      initialTab: 'invite',
      currentRealmName: 'FAMILY-CRAFT',
      currentRealmCode: '',
    });

    expect(screen.getByText('Not set')).toBeInTheDocument();
    expect(screen.getByText(/doesn't have a Realm Code yet/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Open Email App/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Send via Gmail/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Copy Invite/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Copy 1-Tap Link/i })).toBeDisabled();
    expect(screen.queryByLabelText('Email Preview')).not.toBeInTheDocument();
  });

  it('validates optional recipient email addresses before sharing', async () => {
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);
    const { user } = renderRealmInviteModal({ initialTab: 'invite' });

    const emailInput = screen.getByLabelText(/Friend's Email/i);
    await user.type(emailInput, 'good@example.com, bad-email');

    await user.click(screen.getByRole('button', { name: /Send via Gmail/i }));
    expect(
      screen.getByText(/"bad-email" doesn't look like a valid email address/i)
    ).toBeInTheDocument();
    expect(openSpy).not.toHaveBeenCalled();

    // Fixing email allows Gmail compose open
    await user.clear(emailInput);
    await user.type(emailInput, 'friend@example.com');
    await user.click(screen.getByRole('button', { name: /Send via Gmail/i }));

    expect(openSpy).toHaveBeenCalledTimes(1);
    const [gmailUrl, target, features] = openSpy.mock.calls[0];
    expect(String(gmailUrl)).toContain('https://mail.google.com/mail/?');
    expect(String(gmailUrl)).toContain('to=friend%40example.com');
    expect(target).toBe('_blank');
    expect(features).toBe('noopener,noreferrer');
  });

  it('copies 1-tap link and full invite via navigator.clipboard and resets feedback after timeout', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    vi.useFakeTimers();
    render(
      <RealmInviteModal
        initialTab="invite"
        currentRealmName="DRAGONKEEP"
        currentRealmCode="creeper42"
        inviterName="Alice"
        onCreateRealm={vi.fn().mockResolvedValue({ ok: true })}
        onClose={vi.fn()}
      />
    );

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Copy 1-Tap Link/i }));
    });
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText.mock.calls[0][0]).toContain('#join=');
    expect(screen.getByRole('button', { name: /Link Copied!/i })).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(2500);
    });
    expect(screen.getByRole('button', { name: /Copy 1-Tap Link/i })).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Copy Invite/i }));
    });
    expect(writeText).toHaveBeenCalledTimes(2);
    expect(writeText.mock.calls[1][0]).toContain('Subject: Join my CraftForge Realm: DRAGONKEEP!');
    expect(screen.getByRole('button', { name: /Invite Copied!/i })).toBeInTheDocument();
  });

  it('falls back to document.execCommand("copy") when navigator.clipboard.writeText rejects', async () => {
    const execCommand = vi.fn().mockReturnValue(true);
    Object.defineProperty(document, 'execCommand', {
      configurable: true,
      value: execCommand,
    });

    const { user } = renderRealmInviteModal({ initialTab: 'invite' });
    const writeText = vi.fn().mockRejectedValue(new Error('Clipboard blocked'));
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    await user.click(screen.getByRole('button', { name: /Copy 1-Tap Link/i }));

    await waitFor(() => {
      expect(execCommand).toHaveBeenCalledWith('copy');
    });
    expect(screen.getByRole('button', { name: /Link Copied!/i })).toBeInTheDocument();
  });
});

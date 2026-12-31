import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, within, waitFor, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../App';
import { buildJoinUrl } from '../utils/realmInvite';
import { createStarterRealm, hashPin, saveRealmState, saveActivePlayer } from '../store/itemStore';
import { CraftItem, RealmState } from '../types';

function setUrl(pathWithQueryAndHash: string) {
  window.history.replaceState(null, '', pathWithQueryAndHash);
}

async function loginThroughGate(
  user: ReturnType<typeof userEvent.setup>,
  opts: { name: string; pin: string; realmName?: string; realmCode?: string }
) {
  const nameInput = screen.getByLabelText(/Crafter Name/i);
  const pinInput = screen.getByLabelText(/3-Digit PIN/i);
  await user.clear(nameInput);
  await user.type(nameInput, opts.name);
  await user.clear(pinInput);
  await user.type(pinInput, opts.pin);

  if (opts.realmName !== undefined) {
    const realmNameInput = screen.getByLabelText(/REALM NAME/i);
    await user.clear(realmNameInput);
    await user.type(realmNameInput, opts.realmName);
  }
  if (opts.realmCode !== undefined) {
    const realmCodeInput = screen.getByLabelText(/REALM CODE \(PASSWORD\)/i);
    await user.clear(realmCodeInput);
    await user.type(realmCodeInput, opts.realmCode);
  }

  await user.click(screen.getByRole('button', { name: /JOIN REALM & PLAY/i }));
}

describe('App full gameplay integration tests', () => {
  beforeEach(() => {
    localStorage.clear();
    setUrl('/?local=1');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    setUrl('/');
  });

  it('Journey 1: first-time launch -> ProfileGate -> create realm & player -> land in main game UI and enforce returning PIN', async () => {
    const user = userEvent.setup();
    render(<App />);

    // Starts on ProfileGate in offline Local Mode
    expect(screen.getByRole('heading', { name: 'CRAFTFORGE' })).toBeInTheDocument();
    expect(screen.getByText('Local Mode')).toBeInTheDocument();

    // Create a new realm via the RealmInviteModal
    await user.click(screen.getByRole('button', { name: /Create New Realm/i }));
    const realmDialog = screen.getByRole('dialog', { name: 'Create or Share Realm' });
    await user.type(within(realmDialog).getByLabelText(/^Realm Name$/i), 'SKYFORGE');
    await user.type(within(realmDialog).getByLabelText(/Realm Code \(Password\)/i), 'emerald77');
    await user.click(within(realmDialog).getByRole('button', { name: /Create Realm & Get Invite/i }));

    // Switches to invite tab after creation; close modal
    expect(
      await within(realmDialog).findByText(/Realm "SKYFORGE" created & saved to cloud!/i)
    ).toBeInTheDocument();
    await user.click(within(realmDialog).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    // Realm Name & Realm Code are pre-populated on ProfileGate
    expect(screen.getByLabelText(/REALM NAME/i)).toHaveValue('SKYFORGE');
    expect(screen.getByLabelText(/REALM CODE \(PASSWORD\)/i)).toHaveValue('emerald77');

    // Create player Alice with PIN 123
    await loginThroughGate(user, { name: 'Alice', pin: '123' });

    // Lands in main game UI
    expect(await screen.findByText('REALM: SKYFORGE')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Alice/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Item Studio/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Vote on Items/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Shared Chest/i })).toBeInTheDocument();

    // Log out and verify wrong PIN is rejected while correct PIN logs back in
    await user.click(screen.getByRole('button', { name: /Log Out/i }));
    expect(await screen.findByRole('heading', { name: 'CRAFTER LOGIN' })).toBeInTheDocument();

    await loginThroughGate(user, { name: 'Alice', pin: '999' });
    expect(await screen.findByRole('alert')).toHaveTextContent('Wrong 3-digit PIN for Alice!');

    await loginThroughGate(user, { name: 'Alice', pin: '123' });
    expect(await screen.findByText('REALM: SKYFORGE')).toBeInTheDocument();
  });

  it(
    'Journey 2: Studio auto-saves on first edit -> persists as unpublished item -> edit -> hidden from other players -> delete & publish flows',
    async () => {
      const user = userEvent.setup();
      render(<App />);

      // Create realm & log in as Alice
      await loginThroughGate(user, {
        name: 'Alice',
        pin: '111',
        realmName: 'CRAFTWORLD',
        realmCode: 'torch42',
      });
      expect(await screen.findByText('REALM: CRAFTWORLD')).toBeInTheDocument();

      // Verify zero Save Draft button and single Publish It CTA
      expect(screen.queryByRole('button', { name: /Save Draft/i })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Publish It/i })).toBeInTheDocument();

      // Pick a template (Diamond Spear) and tint it Ruby -> auto-saves into an unpublished item
      await user.click(screen.getByRole('button', { name: /Diamond Spear/i }));
      await user.click(screen.getByRole('button', { name: /Tint Ruby/i }));

      const itemNameInput = screen.getByLabelText(/ITEM NAME/i);
      await user.clear(itemNameInput);
      await user.type(itemNameInput, 'Ruby Dragon Spear');

      const descInput = screen.getByLabelText(/WHAT DOES IT DO/i);
      await user.type(descInput, 'Launches fiery ruby bolts!');

      // Switching tabs synchronously flushes auto-save; open Shared Chest and verify unpublished item exists
      await user.click(screen.getByRole('button', { name: /Shared Chest/i }));
      expect(await screen.findByText('Ruby Dragon Spear')).toBeInTheDocument();
      expect(screen.getByText('🔒 UNPUBLISHED')).toBeInTheDocument();

      // Reopen in Item Studio via Edit -> auto-saves edits in place (no manual Save Changes button)
      await user.click(screen.getByRole('button', { name: '✏️ Edit' }));
      expect(screen.queryByRole('button', { name: /Save Changes/i })).not.toBeInTheDocument();
      const editNameInput = screen.getByLabelText(/ITEM NAME/i);
      expect(editNameInput).toHaveValue('Ruby Dragon Spear');
      await user.clear(editNameInput);
      await user.type(editNameInput, 'Super Ruby Spear');

      // Start a second unpublished item via + New Item and delete it from Item Studio
      await user.click(screen.getByRole('button', { name: /New Item/i }));
      await user.type(screen.getByLabelText(/ITEM NAME/i), 'Scrap Throwaway');
      await waitFor(() => {
        expect(screen.getByRole('button', { name: /Delete Item/i })).toBeInTheDocument();
      });
      await user.click(screen.getByRole('button', { name: /Delete Item/i }));
      const deleteDialog = screen.getByRole('dialog');
      await user.click(within(deleteDialog).getByRole('button', { name: /Yes, Delete/i }));
      expect(await screen.findByRole('status')).toHaveTextContent(/Deleted "Scrap Throwaway"/i);

      // Switch to second player Bob -> verify Alice's unpublished item is NOT visible anywhere
      await user.click(screen.getByRole('button', { name: /Log Out/i }));
      await loginThroughGate(user, {
        name: 'Bob',
        pin: '222',
        realmName: 'CRAFTWORLD',
        realmCode: 'torch42',
      });
      expect(await screen.findByRole('button', { name: /Bob/i })).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: /Shared Chest/i }));
      expect(screen.queryByText('Super Ruby Spear')).not.toBeInTheDocument();
      expect(screen.queryByText('Scrap Throwaway')).not.toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: /Vote on Items/i }));
      expect(screen.queryByText('Super Ruby Spear')).not.toBeInTheDocument();

      // Switch back to Alice and publish Super Ruby Spear from Shared Chest
      await user.click(screen.getByRole('button', { name: /Log Out/i }));
      await loginThroughGate(user, {
        name: 'Alice',
        pin: '111',
        realmName: 'CRAFTWORLD',
        realmCode: 'torch42',
      });
      await user.click(screen.getByRole('button', { name: /Shared Chest/i }));
      expect(await screen.findByText('Super Ruby Spear')).toBeInTheDocument();
      expect(screen.queryByText('Scrap Throwaway')).not.toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: '🚀 Publish' }));
      await user.click(screen.getByRole('button', { name: '✓ Publish' }));

      // Published toast appears and unpublished badge disappears
      expect(await screen.findByRole('status')).toHaveTextContent(/Published "Super Ruby Spear"/i);
      expect(screen.queryByText('🔒 UNPUBLISHED')).not.toBeInTheDocument();
    },
    20_000
  );

  it(
    'Journey 3: second player sees blind crafter before voting -> grades in InboxGrader -> crafter revealed -> leaderboard sorted highest-to-lowest',
    async () => {
      const user = userEvent.setup();

      // Seed realm with Alice & Bob and Alice's published item so this journey stays fast & focused
      const starter = createStarterRealm('VOTEREALM', 'torch42');
      const aliceId = 'player-alice';
      const bobId = 'player-bob';
      const caraId = 'player-cara';
      const aliceItem: CraftItem = {
        id: 'item-alice-spear',
        realmCode: 'VOTEREALM',
        name: 'Super Ruby Spear',
        description: 'Launches fiery ruby bolts!',
        category: 'weapon',
        rarity: 'legendary',
        enchanted: true,
        pixels: Array(256).fill('#ff4444'),
        creatorId: aliceId,
        recipientId: 'all',
        createdAt: Date.now() - 1000,
        grade: null,
        votes: {},
        published: true,
      };
      saveRealmState({
        ...starter,
        players: {
          [aliceId]: {
            id: aliceId,
            name: 'Alice',
            avatarId: 'knight',
            color: '#4aedf9',
            pinHash: hashPin('Alice', '111'),
          },
          [bobId]: {
            id: bobId,
            name: 'Bob',
            avatarId: 'explorer',
            color: '#55ff55',
            pinHash: hashPin('Bob', '222'),
          },
          [caraId]: {
            id: caraId,
            name: 'Cara',
            avatarId: 'mage',
            color: '#ffaa00',
            pinHash: hashPin('Cara', '333'),
          },
        },
        items: [aliceItem, ...starter.items],
      });
      saveActivePlayer(bobId);

      render(<App />);

      // Verify blind crafter on Super Ruby Spear in Shared Chest before Bob votes
      await user.click(screen.getByRole('button', { name: /Shared Chest/i }));
      const spearCard = screen
        .getByText('Super Ruby Spear')
        .closest('[role="button"]') as HTMLElement;
      expect(within(spearCard).getByText('Vote to reveal')).toBeInTheDocument();
      expect(within(spearCard).queryByText('Alice')).not.toBeInTheDocument();

      // Filtering "By Alice" must NOT leak unvoted blind item
      await user.click(screen.getByRole('button', { name: 'By Alice' }));
      expect(screen.queryByText('Super Ruby Spear')).not.toBeInTheDocument();

      // Grade/Vote on Super Ruby Spear in InboxGrader (Vote on Items)
      await user.click(screen.getByRole('button', { name: /Vote on Items/i }));
      expect(screen.getAllByText('Mystery Crafter').length).toBeGreaterThanOrEqual(1);
      expect(
        screen.getByText(/Crafted by \?\?\? — Vote to reveal who crafted this!/i)
      ).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: '9' }));
      await user.click(screen.getByRole('button', { name: 'Awesome pixel art!' }));
      await user.click(screen.getByRole('button', { name: 'SUBMIT VOTE (9/10)' }));

      // Crafter Alice is revealed in both the reveal banner/tooltip and toast!
      expect(await screen.findByText(/CRAFTER REVEALED!/i)).toBeInTheDocument();
      expect(screen.getAllByText(/Crafted by Alice/i).length).toBeGreaterThanOrEqual(1);

      // Bob crafts and publishes his own item directly via Publish It modal
      await user.click(screen.getByRole('button', { name: /Item Studio/i }));
      await user.click(screen.getByRole('button', { name: 'Diamond Sword' }));
      const bobNameInput = screen.getByLabelText(/ITEM NAME/i);
      await user.clear(bobNameInput);
      await user.type(bobNameInput, 'Bob Iron Blade');
      await user.click(screen.getByRole('button', { name: /Publish It/i }));
      const publishDialog = screen.getByRole('dialog', { name: /PUBLISH TO REALM/i });
      await user.click(within(publishDialog).getByRole('button', { name: /Yes, Publish It!/i }));

      // Switch to Alice and vote 6/10 on Bob Iron Blade
      await user.click(screen.getByRole('button', { name: /Log Out/i }));
      await loginThroughGate(user, {
        name: 'Alice',
        pin: '111',
        realmName: 'VOTEREALM',
        realmCode: 'torch42',
      });
      await user.click(screen.getByRole('button', { name: /Vote on Items/i }));
      await user.click(screen.getByRole('button', { name: '6' }));
      await user.click(screen.getByRole('button', { name: 'SUBMIT VOTE (6/10)' }));
      expect((await screen.findAllByText(/Crafted by Bob/i)).length).toBeGreaterThanOrEqual(1);

      // Verify leaderboard in Shared Chest is sorted highest-to-lowest average score:
      // Alice (9.0) > Bob (6.0) > Cara (—, ungraded last)
      await user.click(screen.getByRole('button', { name: /Shared Chest/i }));
      const avgLabels = screen.getAllByText(/AVG$/).map((el) => el.textContent);
      expect(avgLabels).toEqual(['Alice AVG', 'Bob AVG', 'Cara AVG']);
      expect(screen.getByText('9.0')).toBeInTheDocument();
      expect(screen.getByText('6.0')).toBeInTheDocument();
      expect(screen.getByText('—')).toBeInTheDocument();
    },
    15_000
  );

  it('Journey 4a: creator can hide and unhide own item in Shared Chest', async () => {
    const user = userEvent.setup();

    // Pre-seed realm with Alice and one published item
    const starter = createStarterRealm('HIDERM', 'secret42');
    const aliceId = 'player-alice';
    const item: CraftItem = {
      id: 'item-hide-me',
      realmCode: 'HIDERM',
      name: 'Vanishing Cloak',
      description: 'Turns you invisible.',
      category: 'armor',
      rarity: 'epic',
      enchanted: true,
      pixels: Array(256).fill('#55ffff'),
      creatorId: aliceId,
      recipientId: 'all',
      createdAt: Date.now(),
      grade: null,
      votes: {},
      published: true,
    };
    saveRealmState({
      ...starter,
      players: {
        [aliceId]: {
          id: aliceId,
          name: 'Alice',
          avatarId: 'knight',
          color: '#4aedf9',
          pinHash: hashPin('Alice', '123'),
        },
      },
      items: [item, ...starter.items],
    });
    saveActivePlayer(aliceId);

    render(<App />);
    await user.click(screen.getByRole('button', { name: /Shared Chest/i }));
    expect(screen.getByText('Vanishing Cloak')).toBeInTheDocument();

    // Inspect and hide
    await user.click(screen.getByText('Vanishing Cloak'));
    const dialog = screen.getByRole('dialog', { name: 'Inspect Vanishing Cloak' });
    await user.click(within(dialog).getByRole('button', { name: /HIDE ITEM/i }));

    // Item removed from All chest view, now in Hidden (1) filter
    expect(screen.queryByText('Vanishing Cloak')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Hidden \(1\)/i }));
    expect(screen.getByText('Vanishing Cloak')).toBeInTheDocument();

    // Unhide restores it to main chest view
    await user.click(screen.getByText('Vanishing Cloak'));
    const hiddenDialog = screen.getByRole('dialog', { name: 'Inspect Vanishing Cloak' });
    await user.click(within(hiddenDialog).getByRole('button', { name: /UNHIDE ITEM/i }));
    expect(screen.getByText('Vanishing Cloak')).toBeInTheDocument();
  });

  it('Journey 4b: cloud sync enforces deletedItemIds and deletedPlayerIds tombstones and persists them to localStorage', async () => {
    setUrl('/'); // Cloud sync enabled (mocked fetch)
    const starter = createStarterRealm('SYNCWORLD', 'stone99');
    const aliceId = 'player-alice';
    const bobId = 'player-bob';
    const itemToDelete: CraftItem = {
      id: 'item-tombstone-1',
      realmCode: 'SYNCWORLD',
      name: 'Doomed Pickaxe',
      description: 'Will be tombstoned remotely.',
      category: 'tool',
      rarity: 'rare',
      enchanted: false,
      pixels: Array(256).fill('#ffaa00'),
      creatorId: aliceId,
      recipientId: 'all',
      createdAt: Date.now(),
      grade: null,
      votes: {},
      published: true,
    };
    const localState: RealmState = {
      ...starter,
      players: {
        [aliceId]: {
          id: aliceId,
          name: 'Alice',
          avatarId: 'knight',
          color: '#4aedf9',
          pinHash: hashPin('Alice', '123'),
        },
        [bobId]: {
          id: bobId,
          name: 'Bob',
          avatarId: 'explorer',
          color: '#55ff55',
          pinHash: hashPin('Bob', '456'),
        },
      },
      items: [itemToDelete, ...starter.items],
    };
    saveRealmState(localState);
    saveActivePlayer(bobId);

    // Remote state tombstones both item-tombstone-1 and player-bob
    const remoteState: RealmState = {
      ...localState,
      deletedItemIds: ['item-tombstone-1'],
      deletedPlayerIds: [bobId],
    };

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      const method = init?.method || 'GET';
      if (method === 'GET') {
        return new Response(
          JSON.stringify({
            fields: {
              payload: { stringValue: JSON.stringify(remoteState) },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ name: 'ok' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    render(<App />);

    // Because Bob is tombstoned via remote sync, App automatically logs Bob out to ProfileGate
    expect(await screen.findByRole('heading', { name: 'CRAFTER LOGIN' })).toBeInTheDocument();

    // Tombstones are persisted in localStorage and tombstoned item & player are stripped
    await waitFor(() => {
      const stored = JSON.parse(localStorage.getItem('craftforge_realm_v1') || '{}') as RealmState;
      expect(stored.deletedItemIds).toContain('item-tombstone-1');
      expect(stored.deletedPlayerIds).toContain(bobId);
      expect(stored.items.some((i) => i.id === 'item-tombstone-1')).toBe(false);
      expect(stored.players[bobId]).toBeUndefined();
    });

    expect(fetchSpy).toHaveBeenCalled();
  });

  it('Journey 5: invite URL query params on boot and hashchange open JoinRealmModal and load invited realm', async () => {
    const user = userEvent.setup();
    setUrl('/?local=1&realm=CASTLE99&code=torch77&from=Alice');

    render(<App />);

    // JoinRealmModal opens automatically on boot
    const inviteDialog = await screen.findByRole('dialog', { name: 'Realm Invitation' });
    expect(within(inviteDialog).getByText('Alice')).toBeInTheDocument();
    expect(within(inviteDialog).getAllByText('CASTLE99').length).toBeGreaterThanOrEqual(1);

    // Dismissing closes modal
    await user.click(within(inviteDialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog', { name: 'Realm Invitation' })).not.toBeInTheDocument();

    // Now simulate opening a #join=... link via hashchange while app is running
    const hashUrl = buildJoinUrl(
      { realmName: 'ENDERKEEP', realmCode: 'obsidian88', inviterName: 'Bob' },
      'http://localhost/'
    );
    const hashPart = hashUrl.slice(hashUrl.indexOf('#'));
    act(() => {
      window.location.hash = hashPart;
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });

    const hashDialog = await screen.findByRole('dialog', { name: 'Realm Invitation' });
    expect(within(hashDialog).getByText('Bob')).toBeInTheDocument();
    expect(within(hashDialog).getAllByText('ENDERKEEP').length).toBeGreaterThanOrEqual(1);

    // Accept invite -> loads ENDERKEEP & pre-fills ProfileGate inputs with toast
    await user.click(within(hashDialog).getByRole('button', { name: /Join Realm!/i }));
    expect(screen.queryByRole('dialog', { name: 'Realm Invitation' })).not.toBeInTheDocument();
    expect(screen.getByLabelText(/REALM NAME/i)).toHaveValue('ENDERKEEP');
    expect(screen.getByLabelText(/REALM CODE \(PASSWORD\)/i)).toHaveValue('obsidian88');
    expect(screen.getByRole('status')).toHaveTextContent(/Loaded Realm "ENDERKEEP"/i);
  });

  it('Journey 6: navigation across all tabs, sound mute toggle, and realm modal open/close cycles', async () => {
    const user = userEvent.setup();
    render(<App />);

    await loginThroughGate(user, {
      name: 'Alice',
      pin: '321',
      realmName: 'NAVREALM',
      realmCode: 'redstone1',
    });
    expect(await screen.findByText('REALM: NAVREALM')).toBeInTheDocument();

    // Toggle Sound -> Muted -> Sound
    const soundBtn = screen.getByRole('button', { name: /Sound/i });
    await user.click(soundBtn);
    expect(screen.getByRole('button', { name: /Muted/i })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Muted/i }));
    expect(screen.getByRole('button', { name: /Sound/i })).toBeInTheDocument();

    // Navigate Studio -> Inbox -> Chest -> Studio
    expect(screen.getByText(/PIXEL CRAFTING BENCH/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Vote on Items/i }));
    expect(screen.getByText('VOTE & RATE ITEMS')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Shared Chest/i }));
    expect(screen.getByText('SHARED DOUBLE CHEST')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Item Studio/i }));
    expect(screen.getByText(/PIXEL CRAFTING BENCH/i)).toBeInTheDocument();

    // Open Share / New Realm modal from top bar, switch tabs, close via X
    await user.click(screen.getByRole('button', { name: /Share \/ New Realm/i }));
    const shareDialog = screen.getByRole('dialog', { name: 'Create or Share Realm' });
    expect(within(shareDialog).getByRole('tab', { name: /Email Invite/i })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    await user.click(within(shareDialog).getByRole('tab', { name: /Create Realm/i }));
    expect(within(shareDialog).getByRole('tab', { name: /Create Realm/i })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    await user.click(within(shareDialog).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    // Open Realm modal from REALM pill, close via backdrop click
    await user.click(screen.getByRole('button', { name: /REALM: NAVREALM/i }));
    const pillDialog = screen.getByRole('dialog', { name: 'Create or Share Realm' });
    await user.click(pillDialog);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('Journey 7: cloud mode rejects missing realm on login and duplicate realm on create', async () => {
    setUrl('/'); // Cloud sync enabled
    const user = userEvent.setup();

    const existingRemote = createStarterRealm('EXISTING', 'secret42');

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('EXISTING')) {
        return new Response(
          JSON.stringify({
            fields: {
              payload: { stringValue: JSON.stringify(existingRemote) },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('', { status: 404 });
    });

    render(<App />);

    // Joining a non-existent realm in cloud mode fails with helpful error
    await loginThroughGate(user, {
      name: 'Alice',
      pin: '123',
      realmName: 'MISSING',
      realmCode: 'wrong99',
    });
    expect(await screen.findByRole('alert')).toHaveTextContent(/Realm "MISSING" not found/i);

    // Attempting to create an already-existing realm in cloud mode returns duplicate error
    await user.click(screen.getByRole('button', { name: /Create New Realm/i }));
    const dialog = screen.getByRole('dialog', { name: 'Create or Share Realm' });
    await user.type(within(dialog).getByLabelText(/^Realm Name$/i), 'EXISTING');
    await user.type(within(dialog).getByLabelText(/Realm Code \(Password\)/i), 'secret42');
    await user.click(within(dialog).getByRole('button', { name: /Create Realm & Get Invite/i }));

    expect(
      await within(dialog).findByText(/Realm "EXISTING" with that Realm Code already exists!/i)
    ).toBeInTheDocument();
  });
});

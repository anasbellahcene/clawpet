// Shared menu template for the pet's right-click menu and the tray icon.
const { app } = require('electron');
const settings = require('./settings');

const SIZE_LABELS = {
  small: 'Small',
  normal: 'Normal',
  large: 'Large',
  huge: 'Huge',
};

/** One-line status such as "Food 80% · Energy 64% · Mood 92%". */
function needsSummary(needs) {
  if (!needs) {
    return 'ClawPet';
  }
  const pct = (value) => `${Math.round(value)}%`;
  return `Food ${pct(needs.satiety)} · Energy ${pct(needs.energy)} · Mood ${pct(needs.happiness)}`;
}

/**
 * @param {object} ctx
 * @param {(action: string) => void} ctx.sendAction  Forwards a trick to the renderer.
 * @param {boolean} ctx.isVisible                    Whether the pet window is shown.
 * @param {() => void} ctx.toggleVisible
 * @param {number} ctx.displayCount
 * @param {() => void} ctx.moveToNextDisplay
 */
function buildMenuTemplate({ sendAction, isVisible, toggleVisible, displayCount, moveToNextDisplay }) {
  const current = settings.get();
  const canAutostart = app.isPackaged;
  const openAtLogin = canAutostart && app.getLoginItemSettings().openAtLogin;

  return [
    { label: needsSummary(current.needs), enabled: false },
    { label: 'Show Stats', click: () => sendAction('stats') },
    {
      label: 'Feed',
      submenu: [
        { label: 'Cookie', click: () => sendAction('feed-cookie') },
        { label: 'Fish', click: () => sendAction('feed-fish') },
        { label: 'Apple', click: () => sendAction('feed-apple') },
      ],
    },
    { type: 'separator' },
    { label: 'Jump', click: () => sendAction('jump') },
    { label: 'Parachute Drop', click: () => sendAction('parachute') },
    { label: 'Rocket Dash', click: () => sendAction('dash') },
    {
      label: 'Animations',
      submenu: [
        { label: 'Dance', click: () => sendAction('dance') },
        { label: 'Cool Sunglasses', click: () => sendAction('sunglasses') },
        { label: 'Backflip', click: () => sendAction('backflip') },
        { label: 'Take a Nap', click: () => sendAction('sleep') },
        { label: 'Give Love', click: () => sendAction('love') },
      ],
    },
    { type: 'separator' },
    {
      label: 'Pause Walking',
      type: 'checkbox',
      checked: current.walkingPaused,
      click: () => settings.update({ walkingPaused: !current.walkingPaused }),
    },
    {
      label: 'Size',
      submenu: settings.SIZES.map((size) => ({
        label: SIZE_LABELS[size],
        type: 'radio',
        checked: current.size === size,
        click: () => settings.update({ size }),
      })),
    },
    {
      label: 'Climb on Windows',
      type: 'checkbox',
      checked: current.climbWindows,
      click: () => settings.update({ climbWindows: !current.climbWindows }),
    },
    ...(displayCount > 1 ? [{ label: 'Move to Next Display', click: moveToNextDisplay }] : []),
    { label: 'Reset Position', click: () => sendAction('reset') },
    { type: 'separator' },
    {
      label: canAutostart ? 'Start with Windows' : 'Start with Windows (installed app only)',
      type: 'checkbox',
      enabled: canAutostart,
      checked: openAtLogin,
      click: (item) => app.setLoginItemSettings({ openAtLogin: item.checked }),
    },
    { label: isVisible ? 'Hide ClawPet' : 'Show ClawPet', click: toggleVisible },
    { type: 'separator' },
    { label: 'Quit ClawPet', click: () => app.quit() },
  ];
}

module.exports = { buildMenuTemplate };

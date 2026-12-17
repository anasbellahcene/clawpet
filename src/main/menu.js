// Shared menu template for the pet's right-click menu and the tray icon.
const { app } = require('electron');
const settings = require('./settings');

const SIZE_LABELS = {
  small: 'Small',
  normal: 'Normal',
  large: 'Large',
  huge: 'Huge',
};

/**
 * @param {object} ctx
 * @param {(action: string) => void} ctx.sendAction  Forwards a trick to the renderer.
 * @param {boolean} ctx.isVisible                    Whether the pet window is shown.
 * @param {() => void} ctx.toggleVisible
 */
function buildMenuTemplate({ sendAction, isVisible, toggleVisible }) {
  const current = settings.get();
  const canAutostart = app.isPackaged;
  const openAtLogin = canAutostart && app.getLoginItemSettings().openAtLogin;

  return [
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

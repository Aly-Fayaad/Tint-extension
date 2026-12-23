import { extractHostname, isRestrictedUrl } from '../shared/messages';
import { getSettings, saveSettings } from '../shared/storage';

chrome.runtime.onInstalled.addListener(async (details) => {
  if (details.reason === 'install') {
    const settings = await getSettings();
    settings.onboardingSeen = false;
    await saveSettings(settings);
  }
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== 'toggle-site-theme') return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || isRestrictedUrl(tab.url).restricted || !extractHostname(tab.url)) {
    return;
  }

  try {
    await chrome.tabs.sendMessage(tab.id, { type: 'TINT_TOGGLE_SITE' });
  } catch {
    // Content script may not be loaded yet on a tab open before install; inject and toggle.
    try {
      await chrome.scripting.executeScript({
        target: { tabId: tab.id, allFrames: true },
        files: ['content/index.js'],
      });
      await chrome.tabs.sendMessage(tab.id, { type: 'TINT_TOGGLE_SITE' });
    } catch {
      // Restricted tab or navigation race — ignore safely.
    }
  }
});

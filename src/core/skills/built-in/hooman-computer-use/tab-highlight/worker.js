// Only loaded in Hooman's dedicated headed browser. No host or page access.
// Keep the ID across service worker restarts so we never adopt a user's group.
async function highlight() {
  const [tab] = await chrome.tabs.query({
    active: true,
    lastFocusedWindow: true,
    windowType: "normal",
  });
  if (!tab) return;
  const { marker } = await chrome.storage.session.get("marker");
  if (marker) {
    const members = await chrome.tabs.query({ groupId: marker.groupId });
    if (members.length === 1 && members[0].id === marker.tabId) {
      if (tab.id === marker.tabId) return;
      const group = await chrome.tabGroups.get(marker.groupId);
      if (group.title === "Hooman" && group.color === "blue")
        await chrome.tabs.ungroup(marker.tabId);
    }
    await chrome.storage.session.remove("marker");
  }
  if (tab.pinned || tab.groupId !== chrome.tabGroups.TAB_GROUP_ID_NONE) return;
  const groupId = await chrome.tabs.group({ tabIds: tab.id });
  await chrome.tabGroups.update(groupId, { title: "Hooman", color: "blue" });
  await chrome.storage.session.set({ marker: { groupId, tabId: tab.id } });
}

// Activation and focus changes often arrive together. Serialize updates and
// re-query the active tab to avoid moving the marker back to a closed tab.
let pending = Promise.resolve();
function sync() {
  pending = pending.then(highlight).catch(() => {
    // A tab may disappear or be dragged during any of the async calls.
  });
}
chrome.runtime.onInstalled.addListener(sync);
chrome.runtime.onStartup.addListener(sync);
chrome.tabs.onActivated.addListener(sync);
chrome.windows.onFocusChanged.addListener(sync);

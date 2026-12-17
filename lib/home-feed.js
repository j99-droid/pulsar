// The "For you" topic chips. YouTube marks one chip as already selected (normally "All") and gives that chip
// no link, so asking the library to "apply" it fails even though the page it would load is the one we already have.
const label = (node) => String(node?.text ?? node?.title ?? '');

export function selectedChip(feed) {
  let nodes;
  try { nodes = feed.filter_nodes?.primary_filters; } catch { return ''; }
  const active = (nodes || []).find((node) => node.is_selected ?? node.selected);
  return active ? label(active) : '';
}

// Resolves to { feed, selected, error? }. A chip that cannot be loaded, or loads nothing usable
// (some chips, like "Custom feed", return an empty page), falls back to the unfiltered feed.
export async function applyChip(feed, chip, { usable = () => true } = {}) {
  const selected = selectedChip(feed);
  if (!chip || chip === selected) return { feed, selected };
  try {
    const filtered = await feed.applyFilter(chip);
    if (!usable(filtered)) return { feed, selected, error: `"${chip}" returned no videos` };
    return { feed: filtered, selected: chip };
  } catch (error) { return { feed, selected, error: error.message }; }
}

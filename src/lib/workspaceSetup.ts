function sharesFromWeights(keys: string[], weights: number[], total: number): Record<string, number> {
  if (keys.length === 0) return {};
  if (keys.length === 1) return { [keys[0]]: total };
  const safeWeights = weights.map((weight) => (Number.isFinite(weight) ? Math.max(0, weight) : 0));
  const weightTotal = safeWeights.reduce((sum, weight) => sum + weight, 0);
  const normalized = weightTotal === 0 ? keys.map(() => 1) : safeWeights;
  const normalizedTotal = normalized.reduce((sum, weight) => sum + weight, 0);
  const exact = normalized.map((weight) => (weight / normalizedTotal) * total);
  const shares = exact.map(Math.floor);
  const remainder = total - shares.reduce((sum, share) => sum + share, 0);
  const order = exact
    .map((share, index) => ({ index, fraction: share - shares[index] }))
    .sort((a, b) => b.fraction - a.fraction || a.index - b.index);
  for (let index = 0; index < remainder; index += 1) shares[order[index].index] += 1;
  return Object.fromEntries(keys.map((key, index) => [key, shares[index]]));
}

export function balanceMatrix(tracks: string[], previous: Record<string, number> = {}): Record<string, number> {
  const uniqueTracks = [...new Set(tracks)];
  const values = uniqueTracks.map((track) => previous[track] ?? 0);
  const total = values.reduce((sum, value) => sum + (Number.isFinite(value) ? Math.max(0, value) : 0), 0);
  return sharesFromWeights(uniqueTracks, values, total === 0 ? 100 : 100);
}

export function setTrackShare(
  previous: Record<string, number>,
  tracks: string[],
  selectedTrack: string,
  requestedShare: number
): Record<string, number> {
  const uniqueTracks = [...new Set(tracks)];
  if (!uniqueTracks.includes(selectedTrack)) return balanceMatrix(uniqueTracks, previous);
  if (uniqueTracks.length === 1) return { [selectedTrack]: 100 };
  const share = Math.round(Math.min(100, Math.max(0, Number.isFinite(requestedShare) ? requestedShare : 0)));
  const otherTracks = uniqueTracks.filter((track) => track !== selectedTrack);
  const otherShares = sharesFromWeights(
    otherTracks,
    otherTracks.map((track) => previous[track] ?? 0),
    100 - share
  );
  return { ...otherShares, [selectedTrack]: share };
}

const hundredths = (v) => Math.round(Number(v) * 100);

/** The version to publish: `here` if it is already past the live one, otherwise the live one plus 0.01. */
export const nextVersion = (here, live) =>
  live === null || hundredths(here) > hundredths(live) ? here : ((hundredths(live) + 1) / 100).toFixed(2);

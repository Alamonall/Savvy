const paths: Record<string, string> = {
  link: 'M10 13a5 5 0 0 0 7 .5l4-4a5 5 0 0 0-7-7l-2 2M14 11a5 5 0 0 0-7-.5l-4 4a5 5 0 0 0 7 7l2-2',
  map: 'M3 5h18v14H3zM9 5v14M12 10h6m-6 4h4',
  down: 'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',
  folder: 'M2 6q0-2 2-2h5l3 3h8q2 0 2 2v9q0 2-2 2H4q-2 0-2-2z',
  layers: 'M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0m-2 5 6 6',
  stop: 'M6 6l12 12M6 18 18 6',
  retry: 'M3 11a9 9 0 1 1 2 7M3 4v7h7',
  more: 'M5 12h.5m6.5 0h.5m6.5 0h.5',
  done: 'M4 12l5 5L20 6',
  failed: 'M12 8v5m0 3v.2M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0',
  queued: 'M12 6v6l4 2M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0',
  grid: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  list: 'M3 5h2m4 0h12M3 12h2m4 0h12M3 19h2m4 0h12',
  sliders: 'M4 6h7m4 0h5M4 12h2m4 0h10M4 18h9m4 0h3M11 4v4M7 10v4m7 2v4',
  film: 'M3 4h18v16H3zM10 9l5 3-5 3z',
  sound: 'M4 10v4m4-9v14m4-16v18m4-14v10m4-7v4',
  cc: 'M2 5h20v14H2zM10 10H7v4h3m7-4h-3v4h3',
  key: 'M11 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M11 12h11m-3 0v4m-4-4v3',
  code: 'M7 7l-5 5 5 5m10-10 5 5-5 5M14 4l-4 16',
  net: 'M2 8q10-9 20 0M5 12q7-6 14 0m-11 4q4-3 8 0m-4 4h.1',
  cut: 'M3 5l18 14M3 19 21 5M6 7a3 3 0 1 1-6 0 3 3 0 1 1 6 0M6 17a3 3 0 1 1-6 0 3 3 0 1 1 6 0'
};
export function icon(name: string) {
  return `<svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linejoin="round" stroke-linecap="round" stroke-width="${name === 'more' ? 3 : 1.8}"><path d="${paths[name] || paths.stop}"/></svg>`;
}
export function renderAction(action: string, id: string, iconName: string, label: string) {
  return `<button type="button" data-${action}="${id}" aria-label="${label}" title="${label}">${icon(iconName)}</button>`;
}

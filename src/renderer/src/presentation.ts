import type { DownloadTask } from '../../shared/types';
export function pastedUrl(value?: string) {
  const text = value?.trim();
  return text && /^https?:\/\/\S+$/i.test(text) && URL.canParse(text) ? text : null;
}
export function taskPresentation(task: DownloadTask) {
  const url = URL.canParse(task.url) ? new URL(task.url) : null;
  const site = url?.hostname.replace(/^www\./, '') || 'Источник';
  const id =
    site === 'youtu.be'
      ? url?.pathname.split('/')[1]
      : /^(?:(?:m|music)\.)?youtube(?:-nocookie)?\.com$/.test(site)
        ? (url?.searchParams.get('v') ??
          url?.pathname.match(/^\/(?:shorts|live|embed)\/([^/]+)/)?.[1])
        : null;
  const thumbnail =
    id && /^[\w-]{11}$/.test(id) ? 'https://i.ytimg.com/vi/' + id + '/mqdefault.jpg' : null;
  const recent = task.log.slice(-120).reverse();
  const progress = recent.find((line) => line.includes('[download]') && line.includes('%'));
  const speed = progress?.match(/\bat\s+([\d.]+\s*[KMGT]?i?B\/s)/i)?.[1];
  const size = progress?.match(/\bof\s+~?\s*([\d.]+\s*[KMGT]?i?B)/i)?.[1];
  const extension = recent
    .find((line) => /Destination:|Merging formats into/.test(line))
    ?.match(/\.(mp4|webm|mov|mkv|mp3|m4a|opus|aac|flac|wav)"?$/i)?.[1]
    ?.toUpperCase();
  return { site, thumbnail, speed, size, extension };
}

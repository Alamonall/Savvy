import assert from 'node:assert/strict';
import test from 'node:test';
import { appendTaskLog, taskPresentation } from '../src/shared/task-media.ts';
import { pastedUrl } from '../src/renderer/src/presentation.ts';
test('вставка принимает одну веб-ссылку', () => {
  assert.equal(pastedUrl(' https://example.org/x?q=1\n'), 'https://example.org/x?q=1');
  for (const value of [
    'file:///etc',
    'javascript:alert(1)',
    'https://a https://b',
    'текст',
    'https://',
    undefined
  ])
    assert.equal(pastedUrl(value), null);
});
test('карточка извлекает данные последнего потока и обложку YouTube', () => {
  const log = [
    '[download] Destination: video.mp4',
    '[download] 10% of 21MiB at 1MiB/s',
    '[download] 55% of ~ 21MiB at 2.5MiB/s ETA 00:10'
  ];
  const info = taskPresentation({ url: 'https://youtu.be/abcdefghijk', log });
  assert.equal(info.speed, '2.5MiB/s');
  assert.equal(info.size, '21MiB');
  assert.equal(info.extension, 'MP4');
  assert.equal(info.thumbnail, 'https://i.ytimg.com/vi/abcdefghijk/mqdefault.jpg');
  assert.equal(
    taskPresentation({ url: 'https://youtube.com.example.org/watch?v=abcdefghijk', log: [] })
      .thumbnail,
    null
  );
});

test('карточка не строит URL превью из произвольного пути или невалидного ID', () => {
  for (const url of [
    'не ссылка',
    'https://youtube.com/watch?v=bad',
    'https://youtu.be/abc%22bad',
    'https://example.org/watch?v=abcdefghijk'
  ]) {
    const info = taskPresentation({ url, log: [] });
    assert.equal(info.thumbnail, null);
    assert.equal(info.speed, undefined);
    assert.equal(info.size, undefined);
  }
});

test('короткие видео, прямые эфиры и встроенные плееры используют тот же формат превью', () => {
  for (const path of ['shorts', 'live', 'embed']) {
    const result = taskPresentation({
      url: 'https://www.youtube.com/' + path + '/a-b_c123456',
      log: []
    });
    assert.equal(result.thumbnail, 'https://i.ytimg.com/vi/a-b_c123456/mqdefault.jpg');
  }
});

test('расширение сохраняется для длинного лога и уже скачанного файла', () => {
  const url = 'https://example.org/video';
  const task = { url, log: [] };
  appendTaskLog(task, ['[download] Destination: video.webm']);
  appendTaskLog(task, Array(300).fill('[download] 25% of 50MiB'));
  assert.equal(task.log.length, 300);
  assert.ok(!task.log.some((line) => line.includes('Destination:')));
  assert.equal(taskPresentation(task).extension, 'WEBM');
  assert.equal(
    taskPresentation({ url, log: ['[download] video.mkv has already been downloaded'] }).extension,
    'MKV'
  );
});

test('объединение сохраняет размер последнего потока и итоговое расширение', () => {
  const task = { url: 'https://example.org/video', log: [] };
  appendTaskLog(task, [
    '[download] Destination: video.webm',
    '[download] 100% of 21MiB',
    '[Merger] Merging formats into "video.mp4"'
  ]);
  for (const source of [task, { url: task.url, log: task.log }]) {
    const info = taskPresentation(source);
    assert.equal(info.extension, 'MP4');
    assert.equal(info.size, '21MiB');
  }
});

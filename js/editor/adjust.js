import { cleanImage } from './advanced.js';
import { release } from '../core.js';
export function adjustments(dialog) {
  const panel = document.createElement('div');
  panel.className = 'image-adjust';
  const fields = [
    ['angle', 'Rotate', 0, 270, 0, 90],
    ['opacity', 'Opacity %', 5, 100, 100, 1],
    ['brightness', 'Brightness %', 20, 200, 100, 1],
    ['contrast', 'Contrast %', 20, 200, 100, 1],
    ['left', 'Crop left %', 0, 48, 0, 1],
    ['right', 'Crop right %', 0, 48, 0, 1],
    ['top', 'Crop top %', 0, 48, 0, 1],
    ['bottom', 'Crop bottom %', 0, 48, 0, 1],
  ];
  panel.innerHTML =
    fields
      .map(
        ([id, title, min, max, value, step]) =>
          '<label>' +
          title +
          ' <output>' +
          value +
          '</output><input type="range" data-adjust="' +
          id +
          '" min="' +
          min +
          '" max="' +
          max +
          '" step="' +
          step +
          '" value="' +
          value +
          '"></label>'
      )
      .join('') +
    '<label><input type="checkbox" data-adjust="flip"> Flip horizontally</label><label><input type="checkbox" data-adjust="vertical"> Flip vertically</label>';
  dialog.querySelector('.ed-checker').after(panel);
  const inputs = [...panel.querySelectorAll('input')];
  function reset() {
    for (const i of inputs) {
      i.checked = false;
      i.value = i.defaultValue;
      if (i.type === 'range') i.previousElementSibling.value = i.value;
    }
  }
  function draw(source, target, remove, threshold, preview) {
    const opts = {};
    for (const i of inputs) {
      opts[i.dataset.adjust] = i.type === 'checkbox' ? i.checked : +i.value;
      if (i.type === 'range') i.previousElementSibling.value = i.value;
    }
    const w = (source.width * (100 - opts.left - opts.right)) / 100,
      h = (source.height * (100 - opts.top - opts.bottom)) / 100;
    const tmp = document.createElement('canvas'),
      scale = preview ? Math.min(1, 640 / Math.max(w, h)) : 1;
    tmp.width = Math.max(1, Math.round((opts.angle % 180 ? h : w) * scale));
    tmp.height = Math.max(1, Math.round((opts.angle % 180 ? w : h) * scale));
    const ctx = tmp.getContext('2d');
    ctx.translate(tmp.width / 2, tmp.height / 2);
    ctx.rotate((opts.angle * Math.PI) / 180);
    ctx.scale(opts.flip ? -1 : 1, opts.vertical ? -1 : 1);
    ctx.globalAlpha = opts.opacity / 100;
    ctx.filter = 'brightness(' + opts.brightness + '%) contrast(' + opts.contrast + '%)';
    ctx.drawImage(
      source,
      (source.width * opts.left) / 100,
      (source.height * opts.top) / 100,
      w,
      h,
      (-w * scale) / 2,
      (-h * scale) / 2,
      w * scale,
      h * scale
    );
    cleanImage(tmp, target, remove, threshold, false);
    release(tmp);
  }
  return { draw, reset, panel };
}

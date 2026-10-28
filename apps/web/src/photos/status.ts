import { MIN_HOMOGRAPHY_PAIRS, type PhotoFit } from '@pps/model';

// Состояние выпрямления фото словами: в списке фото и в редакторе.

/** Невязка, после которой точку стоит перепроверить: точность паспорта — сантиметры, мм. */
export const RESIDUAL_TOLERANCE = 30;

/** Коротко для списка фото. */
export function fitBadge(fit: PhotoFit | undefined): string {
  if (!fit) {
    return 'не привязано';
  }
  switch (fit.kind) {
    case 'incomplete':
      return `точек ${String(MIN_HOMOGRAPHY_PAIRS - fit.missing)} из ${String(MIN_HOMOGRAPHY_PAIRS)}`;
    case 'degenerate':
      return 'не выпрямить';
    case 'mirrored':
      return 'точки перепутаны';
    case 'fitted':
      return fit.residuals.length > MIN_HOMOGRAPHY_PAIRS
        ? `выпрямлено, ±${String(Math.round(Math.max(...fit.residuals)))} мм`
        : 'выпрямлено';
  }
}

/** Подробно для редактора: что сделать дальше или насколько точно выпрямлено. */
export function fitMessage(fit: PhotoFit): string {
  switch (fit.kind) {
    case 'incomplete':
      return `Нужно ещё ${String(fit.missing)} ${fit.missing === 1 ? 'точка' : 'точки'}: тап по фото, потом по узлу на развёртке.`;
    case 'degenerate':
      return 'Фото не выпрямить: точки совпадают или три из четырёх на одной прямой.';
    case 'mirrored':
      return 'Точки перепутаны: фото выходит зеркальным.';
    case 'fitted': {
      if (fit.residuals.length === MIN_HOMOGRAPHY_PAIRS) {
        return 'Выпрямлено по 4 точкам. Точность видна с пятой точки: добавьте ещё узлы.';
      }
      const worst = Math.max(...fit.residuals);
      const summary = `Выпрямлено по ${String(fit.residuals.length)} точкам, невязка до ${String(Math.round(worst))} мм.`;
      return worst > RESIDUAL_TOLERANCE
        ? `${summary} Проверьте точку ${String(fit.residuals.indexOf(worst) + 1)}: она не на своём узле или край кадра искажён шириком.`
        : summary;
    }
  }
}

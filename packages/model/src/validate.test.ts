import { describe, expect, it } from 'vitest';
import { getEntity } from './layout';
import type { Layout } from './schema';
import {
  createPlumbedStudioLayout,
  createStudioLayout,
  createStudioProject,
  createWallLayout,
} from './test-fixtures';
import { validateLayout, validateProject } from './validate';

/** Проблемы в виде «код сущность» — ожидания короче и читаются глазами. */
function problemsOf(layout: Layout): string[] {
  return validateLayout(layout).map((issue) => `${issue.code} ${issue.entityId}`);
}

function addSecondLevel(layout: Layout): void {
  layout.levels.second = { id: 'second', name: '2 этаж', elevation: 3000, height: 2700 };
  layout.vertices.e = { id: 'e', levelId: 'second', x: -1000, y: 2000 };
}

describe('validateLayout', () => {
  it('не находит проблем в корректной раскладке', () => {
    expect(validateLayout(createStudioLayout())).toEqual([]);
  });

  it('замечает ключ словаря, не совпадающий с id', () => {
    const layout = createStudioLayout();
    layout.items.chair = getEntity(layout.items, 'sofa');
    delete layout.items.sofa;
    expect(problemsOf(layout)).toEqual(['id-mismatch sofa']);
  });

  describe('ссылки', () => {
    it('сообщает о ненайденных узлах и этажах', () => {
      const layout = createStudioLayout();
      getEntity(layout.walls, 'east').end = 'ghost';
      getEntity(layout.items, 'sofa').levelId = 'attic';
      expect(problemsOf(layout)).toEqual(['missing-reference east', 'missing-reference sofa']);
    });

    it('сообщает о подложке на несуществующем этаже', () => {
      const layout = createStudioLayout();
      layout.underlays.plan = {
        id: 'plan',
        levelId: 'attic',
        image: 'image',
        width: 1200,
        height: 800,
        origin: { x: 0, y: 4000 },
        scale: 5,
      };
      expect(problemsOf(layout)).toEqual(['missing-reference plan']);
    });

    it('сообщает о проёме на несуществующей стене', () => {
      const layout = createStudioLayout();
      getEntity(layout.openings, 'window').wallId = 'ghost';
      expect(problemsOf(layout)).toEqual(['missing-reference window']);
    });

    it('не проверяет проёмы на стене с битыми ссылками', () => {
      const layout = createStudioLayout();
      getEntity(layout.walls, 'south').start = 'ghost';
      expect(problemsOf(layout)).toEqual(['missing-reference south']);
    });
  });

  describe('стены', () => {
    it('замечает два узла в одной точке', () => {
      const layout = createStudioLayout();
      layout.vertices.a2 = { ...getEntity(layout.vertices, 'a'), id: 'a2' };
      expect(problemsOf(layout)).toEqual(['coincident-vertices a2']);
    });

    it('замечает стену нулевой длины', () => {
      const layout = createStudioLayout();
      layout.walls.stub = { ...getEntity(layout.walls, 'south'), id: 'stub', end: 'a' };
      expect(problemsOf(layout)).toEqual(['degenerate-wall stub']);
    });

    it('замечает стену между узлами разных этажей', () => {
      const layout = createStudioLayout();
      addSecondLevel(layout);
      layout.walls.stair = { ...getEntity(layout.walls, 'south'), id: 'stair', end: 'e' };
      expect(problemsOf(layout)).toEqual(['level-mismatch stair']);
    });

    it('замечает вторую стену между теми же узлами, даже в обратную сторону', () => {
      const layout = createStudioLayout();
      layout.walls.twin = { ...getEntity(layout.walls, 'south'), id: 'twin', start: 'b', end: 'a' };
      expect(problemsOf(layout)).toEqual(['duplicate-wall twin']);
    });
  });

  describe('проёмы', () => {
    it('замечает проём за краем стены', () => {
      const layout = createStudioLayout();
      getEntity(layout.openings, 'window').width = 4500;
      expect(problemsOf(layout)).toEqual(['opening-out-of-wall window']);
    });

    it('допускает проём вплотную к краю стены', () => {
      const layout = createStudioLayout();
      getEntity(layout.openings, 'window').width = 4000;
      expect(problemsOf(layout)).toEqual([]);
    });

    it('замечает проём выше потолка', () => {
      const layout = createStudioLayout();
      getEntity(layout.openings, 'entrance').height = 2800;
      expect(problemsOf(layout)).toEqual(['opening-out-of-wall entrance']);
    });

    it('сверяет высоту проёма с собственной высотой стены', () => {
      const layout = createStudioLayout();
      getEntity(layout.walls, 'north').height = 2000;
      expect(problemsOf(layout)).toEqual(['opening-out-of-wall entrance']);
    });

    it('замечает наложение проёмов на одной стене', () => {
      const layout = createStudioLayout();
      layout.openings.second = {
        ...getEntity(layout.openings, 'window'),
        id: 'second',
        offset: 3000,
      };
      expect(problemsOf(layout)).toEqual(['openings-overlap second']);
    });

    it('допускает проёмы встык', () => {
      const layout = createStudioLayout();
      layout.openings.second = {
        ...getEntity(layout.openings, 'window'),
        id: 'second',
        offset: 3500,
      };
      expect(problemsOf(layout)).toEqual([]);
    });

    it('допускает окно над проёмом', () => {
      const layout = createStudioLayout();
      layout.openings.transom = {
        id: 'transom',
        kind: 'window',
        wallId: 'north',
        offset: 500,
        width: 900,
        height: 400,
        sill: 2200,
      };
      expect(problemsOf(layout)).toEqual([]);
    });

    it('называет проём, на который наложился другой', () => {
      const layout = createStudioLayout();
      const wide = getEntity(layout.openings, 'window');
      Object.assign(wide, { offset: 0, width: 5000 });
      layout.openings.left = { ...wide, id: 'left', offset: 1000, width: 500 };
      layout.openings.right = { ...wide, id: 'right', offset: 3000, width: 500 };

      expect(validateLayout(layout).map((issue) => `${issue.entityId}: ${issue.message}`)).toEqual([
        'left: Накладывается на проём window',
        'right: Накладывается на проём window',
      ]);
    });
  });

  describe('комнаты', () => {
    it('замечает контур нулевой площади', () => {
      const layout = createStudioLayout();
      layout.vertices.m = { id: 'm', levelId: 'first', x: 3000, y: 0 };
      getEntity(layout.rooms, 'studio').boundary = ['a', 'm', 'b'];
      expect(problemsOf(layout)).toEqual(['degenerate-room studio']);
    });

    it('замечает повтор узла в контуре', () => {
      const layout = createStudioLayout();
      getEntity(layout.rooms, 'studio').boundary = ['a', 'b', 'c', 'b', 'd'];
      expect(validateLayout(layout).map((issue) => issue.message)).toEqual([
        'Узел контура повторяется',
      ]);
    });

    it('замечает контур с узлами разных этажей', () => {
      const layout = createStudioLayout();
      addSecondLevel(layout);
      getEntity(layout.rooms, 'studio').boundary.push('e');
      expect(problemsOf(layout)).toEqual(['level-mismatch studio']);
    });

    it('замечает самопересечение контура', () => {
      const layout = createStudioLayout();
      getEntity(layout.rooms, 'studio').boundary = ['a', 'b', 'd', 'c'];
      expect(validateLayout(layout).map((issue) => issue.message)).toEqual([
        'Контур пересекает сам себя',
      ]);
    });

    it('замечает узел, который контур пропускает на своём ребре', () => {
      const layout = createStudioLayout();
      layout.vertices.m = { id: 'm', levelId: 'first', x: 3000, y: 0 };
      expect(problemsOf(layout)).toEqual(['room-skips-vertex studio']);
    });

    it('замечает комнату уже толщины стен', () => {
      const layout = createWallLayout(
        { a: [0, 0], b: [1000, 0], c: [1000, 150], d: [0, 150] },
        { ab: ['a', 'b'], bc: ['b', 'c'], cd: ['c', 'd'], da: ['d', 'a'] },
      );
      layout.rooms.niche = { id: 'niche', kind: 'storage', boundary: ['a', 'b', 'c', 'd'] };
      expect(problemsOf(layout)).toEqual(['degenerate-room niche']);
    });

    it('сообщает о ненайденном узле контура', () => {
      const layout = createStudioLayout();
      getEntity(layout.rooms, 'studio').boundary.push('ghost');
      expect(problemsOf(layout)).toEqual(['missing-reference studio']);
    });
  });
});

describe('validateProject', () => {
  it('помечает проблемы раскладки вариантом', () => {
    const project = createStudioProject();
    const layout = getEntity(project.variants, 'base').layout;
    getEntity(layout.items, 'sofa').levelId = 'attic';

    expect(validateProject(project)).toEqual([
      {
        code: 'missing-reference',
        entityId: 'sofa',
        variantId: 'base',
        message: 'Этаж attic не найден',
      },
    ]);
  });

  it('требует существующий базовый вариант', () => {
    const project = createStudioProject();
    project.baseVariantId = 'ghost';
    expect(validateProject(project).map((issue) => issue.code)).toEqual(['missing-reference']);
  });
});

describe('разводка', () => {
  it('не находит проблем в студии с разводкой: ниже чистого пола — стяжка', () => {
    expect(validateLayout(createPlumbedStudioLayout())).toEqual([]);
  });

  it('сообщает о ненайденных стенах и этажах', () => {
    const layout = createPlumbedStudioLayout();
    Object.assign(getEntity(layout.routes, 'riser'), { wallId: 'ghost' });
    Object.assign(getEntity(layout.routes, 'screed'), { levelId: 'attic' });
    Object.assign(getEntity(layout.collectors, 'manifold'), { wallId: 'ghost' });
    expect(problemsOf(layout)).toEqual([
      'missing-reference riser',
      'missing-reference screed',
      'missing-reference manifold',
    ]);
  });

  it('замечает трассу, вывод и коллектор за гранью стены', () => {
    const layout = createPlumbedStudioLayout();
    // Внутренняя грань южной стены кончается в 100 мм от узлов, потолок — 2700.
    Object.assign(getEntity(layout.routes, 'riser'), {
      points: [
        { u: 5901, v: 0 },
        { u: 5000, v: 0 },
      ],
    });
    Object.assign(getEntity(layout.outlets, 'washer'), { position: { u: 4500, v: 2701 } });
    Object.assign(getEntity(layout.collectors, 'manifold'), { offset: 3500 });
    expect(problemsOf(layout)).toEqual([
      'out-of-wall riser',
      'out-of-wall washer',
      'out-of-wall manifold',
    ]);
  });

  it('пускает внешнюю грань за узел до внешнего угла', () => {
    const layout = createPlumbedStudioLayout();
    const riser = getEntity(layout.routes, 'riser');
    Object.assign(riser, {
      side: 'right',
      points: [
        { u: -100, v: 0 },
        { u: 6100, v: 0 },
      ],
    });
    expect(problemsOf(layout)).toEqual([]);

    Object.assign(riser, {
      points: [
        { u: -101, v: 0 },
        { u: 6100, v: 0 },
      ],
    });
    expect(problemsOf(layout)).toEqual(['out-of-wall riser']);
  });

  it('замечает отрезок нулевой длины', () => {
    const layout = createPlumbedStudioLayout();
    Object.assign(getEntity(layout.routes, 'screed'), {
      points: [
        { x: 100, y: 100 },
        { x: 100, y: 100 },
      ],
    });
    expect(problemsOf(layout)).toEqual(['degenerate-route screed']);
  });

  it('не падает на трассе у стены с битым узлом', () => {
    const layout = createPlumbedStudioLayout();
    getEntity(layout.walls, 'south').end = 'ghost';
    expect(problemsOf(layout)).toEqual(['missing-reference south']);
  });
});

describe('фото', () => {
  it('сообщает о ненайденной стене и этаже привязки, точки за краем стены пропускает', () => {
    const layout = createStudioLayout();
    const photo = { image: 'img', width: 4000, height: 3000 };
    layout.photos = {
      loose: { ...photo, id: 'loose' },
      wide: {
        ...photo,
        id: 'wide',
        anchor: {
          surface: 'wall',
          wallId: 'south',
          side: 'left',
          points: [{ pixel: { x: 10, y: 10 }, at: { u: 9000, v: 2700 } }],
        },
      },
      lost: {
        ...photo,
        id: 'lost',
        anchor: { surface: 'wall', wallId: 'ghost', side: 'left', points: [] },
      },
      attic: {
        ...photo,
        id: 'attic',
        anchor: { surface: 'floor', levelId: 'attic', points: [] },
      },
    };
    expect(problemsOf(layout)).toEqual(['missing-reference lost', 'missing-reference attic']);
  });
});

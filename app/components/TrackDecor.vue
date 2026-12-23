<script setup>
// Фоновые рисунки страницы трека: походные атрибуты в полях по бокам от
// контейнера 1080px — ели, палатка, костёр, рюкзак, компас, треккинговые палки,
// термос с кружкой, ботинок и пунктирная тропа с пином. Тонкий контурный штрих
// в духе макета design/des.png. Слой декоративный: position: fixed, z-index: -1
// внутри stacking context страницы (isolation: isolate в pages/track/[slug].vue),
// pointer-events: none; на узких экранах скрыт
</script>

<template>
  <div class="track-decor" aria-hidden="true">
    <div class="track-decor__side track-decor__side--left">
      <!-- ель -->
      <svg class="track-decor__item track-decor__item--fir" viewBox="0 0 64 88">
        <path d="M32 4V13" />
        <path d="M32 12 L18 32 H25 L13 50 H22 L9 68 H55 L42 50 H51 L39 32 H46 Z" />
        <path d="M32 68V84" />
        <path d="M24 84h16" />
      </svg>

      <!-- палатка -->
      <svg class="track-decor__item track-decor__item--tent" viewBox="0 0 120 86">
        <path d="M4 76h112" />
        <path d="M14 76 L60 18 L106 76" />
        <path d="M60 18 L84 76" />
        <path d="M46 76 L60 44 V76" />
        <path d="M14 76 L8 82" />
        <path d="M106 76 L112 82" />
      </svg>

      <!-- костёр -->
      <svg class="track-decor__item track-decor__item--campfire" viewBox="0 0 84 84">
        <path d="M20 72 L64 62 M20 62 L64 72" />
        <path d="M10 76c21 6 43 6 64 0" />
        <path
          d="M42 62c-10-5-10-14-4-22 1 6 4 6 5 1 1-6 4-11 9-15-2 11 8 18 5 28-2 6-8 9-15 8Z"
        />
        <path d="M43 56c-3-4-1-8 2-11" />
      </svg>

      <!-- рюкзак -->
      <svg class="track-decor__item track-decor__item--backpack" viewBox="0 0 84 104">
        <path d="M24 30C24 18 32 12 42 12s18 6 18 18l2 52c0 8-6 12-20 12s-20-4-20-12Z" />
        <path d="M34 14c0-8 16-8 16 0" />
        <path d="M23 36c7 5 31 5 38 0" />
        <path d="M30 58h24v20c0 6-6 8-12 8s-12-2-12-8Z" />
        <path d="M23 46c-10 0-10 22 0 22 M61 46c10 0 10 22 0 22" />
      </svg>

      <!-- компас -->
      <svg class="track-decor__item track-decor__item--compass" viewBox="0 0 76 76">
        <circle cx="38" cy="38" r="28" />
        <circle cx="38" cy="38" r="2.6" />
        <path d="M38 18 L44 38 L38 58 L32 38 Z" />
        <path d="M38 8v6 M38 62v6 M8 38h6 M62 38h6" />
      </svg>
    </div>

    <div class="track-decor__side track-decor__side--right">
      <!-- треккинговые палки -->
      <svg class="track-decor__item track-decor__item--poles" viewBox="0 0 100 120">
        <path d="M24 30 L72 112" />
        <path d="M16 16 L24 30" stroke-width="4.5" />
        <path d="M59 103 L71 96" />
        <path d="M76 30 L28 112" />
        <path d="M84 16 L76 30" stroke-width="4.5" />
        <path d="M44 100 L30 92" />
      </svg>

      <!-- термос и кружка -->
      <svg class="track-decor__item track-decor__item--thermos" viewBox="0 0 100 104">
        <path d="M18 30h26v60c0 4-3 6-6 6H24c-3 0-6-2-6-6Z" />
        <path d="M21 16h20c2 0 3 1 3 3v11H18V19c0-2 1-3 3-3Z" />
        <path d="M18 38h26" />
        <path d="M62 52h22v34c0 5-4 8-11 8s-11-3-11-8Z" />
        <path d="M84 62c8 0 8 18 0 18" />
        <path d="M68 44c-2-5 4-7 2-12 M78 44c-2-5 4-7 2-12" />
      </svg>

      <!-- ботинок -->
      <svg class="track-decor__item track-decor__item--boot" viewBox="0 0 110 84">
        <path d="M28 12h22c2 0 4 2 4 6v22c0 7 3 11 10 14l22 8c10 3 16 7 16 14H28Z" />
        <path d="M24 76h80" />
        <path d="M28 22h26" />
        <path d="M36 30l12 4 M36 38l12 4 M36 46l12 4" />
      </svg>

      <!-- пунктирная тропа с пином -->
      <svg class="track-decor__item track-decor__item--trail" viewBox="0 0 130 120">
        <path
          d="M6 114c28-10 16-28 40-36 18-6 8-22 28-28 10-4 12 2 18 10"
          stroke-dasharray="1 8"
        />
        <path d="M92 14c10 0 18 8 18 18 0 12-18 26-18 26s-18-14-18-26c0-10 8-18 18-18Z" />
        <circle cx="92" cy="32" r="6" />
      </svg>
    </div>
  </div>
</template>

<style scoped>
/* Слой лежит в stacking context страницы трека (isolation: isolate) с
   отрицательным z-index: выше бумажного фона .track-page, ниже карточек.
   Рельсы фиксированные, поэтому атрибуты остаются по бокам при прокрутке */
.track-decor {
  position: fixed;
  inset: 0;
  z-index: -1;
  overflow: hidden;
  color: color-mix(in srgb, var(--tm-forest) 19%, transparent);
  pointer-events: none;
}

.track-decor__side {
  position: absolute;
  top: 0;
  bottom: 0;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 18px;
  box-sizing: border-box;
  width: calc((100vw - 1080px) / 2);
  padding: 28px 24px;
}

/* Прижаты к контейнеру: у левого поля рисунки выровнены по правому краю,
   у правого — по левому, так что на широком экране не улетают к краям */
.track-decor__side--left {
  left: 0;
  align-items: flex-end;
}

.track-decor__side--right {
  right: 0;
  align-items: flex-start;
}

.track-decor__item {
  flex: 0 0 auto;
  height: auto;
  overflow: visible;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
}

/* Ширина рисунка — меньшее из желаемого размера и свободного поля: на
   1320px поле сужается, и атрибуты уменьшаются вместе с ним */
.track-decor__item--fir {
  width: min(72px, 100%);
}

.track-decor__item--tent {
  width: min(132px, 100%);
}

.track-decor__item--campfire {
  width: min(78px, 100%);
}

.track-decor__item--backpack {
  width: min(88px, 100%);
}

.track-decor__item--compass {
  width: min(62px, 100%);
}

.track-decor__item--poles {
  width: min(62px, 100%);
}

.track-decor__item--thermos {
  width: min(84px, 100%);
}

.track-decor__item--boot {
  width: min(112px, 100%);
}

.track-decor__item--trail {
  width: min(136px, 100%);
}

/* Меньше 120px поля сбоку — рисунки уже не читаются, поэтому слой скрыт;
   при низком окне колонка атрибутов не помещается по высоте */
@media (max-width: 1319px), (max-height: 639px) {
  .track-decor {
    display: none;
  }
}

@media print {
  .track-decor {
    display: none;
  }
}
</style>

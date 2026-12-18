<template>
  <section id="how" class="how">
    <div class="wrap how-grid">
      <div>
        <p class="eyebrow">Как это работает?</p>
        <h2>От трека до готового маршрута — <span class="u">за несколько минут.</span></h2>
      </div>
      <ol class="steps">
        <li class="rv">
          <span class="tile light">
            <svg
              class="ic"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M12 16V4M7 9l5-5 5 5" />
              <path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
            </svg>
          </span>
          <b>Загрузи трек</b>
          <small>GPX-файл с маршрутом</small>
        </li>
        <li class="ar" aria-hidden="true">
          <svg
            class="ic"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <path d="M4 12h15M13 6l6 6-6 6" />
          </svg>
        </li>
        <li class="rv">
          <span class="tile light">
            <svg
              class="ic"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M13 4H6a3 3 0 0 0-3 3v11a3 3 0 0 0 3 3h11a3 3 0 0 0 3-3v-7" />
              <path d="M18 3v6M15 6h6" />
              <circle cx="8.5" cy="10" r="1.6" />
              <path d="m4 19 5-5 3 2.5 3-3 4 3.5" />
            </svg>
          </span>
          <b>Добавь фото</b>
          <small>Кадры с маршрута, они сами встанут на трек по EXIF</small>
        </li>
        <li class="ar" aria-hidden="true">
          <svg
            class="ic"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <path d="M4 12h15M13 6l6 6-6 6" />
          </svg>
        </li>
        <li class="rv">
          <span class="tile light">
            <svg
              class="ic"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21Z" />
              <circle cx="12" cy="9.5" r="2.6" />
            </svg>
          </span>
          <b>Опубликуй</b>
          <small>Расскажи об опыте и поделись с другими</small>
        </li>
      </ol>
    </div>
  </section>
</template>

<style scoped>
.how {
  background: var(--night) url(/landing/topo-dark.svg);
  color: #fff;
  padding: 70px 0;
}

.how-grid {
  display: grid;
  grid-template-columns: 1fr 1.3fr;
  gap: 48px;
  align-items: center;
}

.how h2 {
  font-size: clamp(28px, 3.4vw, 46px);
}

.how .u {
  white-space: normal;
}

.steps {
  list-style: none;
  display: flex;
  align-items: flex-start;
  gap: 16px;
}

.steps li {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}

.steps li.ar {
  flex: none;
  width: 28px;
  color: var(--lime);
  margin-top: 18px;
}

.steps .ar svg {
  width: 28px;
  height: 28px;
}

.steps b {
  font-size: 17px;
  margin-top: 12px;
}

.steps small {
  color: rgba(244, 242, 235, 0.8);
  font-size: 14px;
  line-height: 1.4;
}

@media (max-width: 1000px) {
  .how-grid {
    grid-template-columns: 1fr;
    gap: 36px;
  }

  .steps {
    flex-wrap: wrap;
  }
}

@media (max-width: 640px) {
  .steps {
    flex-direction: column;
    gap: 22px;
  }

  .steps li.ar {
    display: none;
  }
}
</style>

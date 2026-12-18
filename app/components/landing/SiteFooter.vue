<template>
  <footer class="footer">
    <div class="wrap foot-row">
      <span class="foot-logo" aria-label="Трекаем.ру">
        <img src="/brand/icon.svg" alt="" class="lg-i" loading="lazy" />
      </span>
      <p style="margin-top: 8px;">
        Олег Зернов 
        <a class="mail" href="mailto:zernov@oleg-krd.ru">zernov@oleg-krd.ru</a>
      </p>
      <a href="#top" class="to-top">Наверх</a>
    </div>
  </footer>
</template>

<style scoped>
.footer {
  background: var(--night);
  color: rgba(244, 242, 235, 0.7);
  padding: 34px 0;
  font-size: 14px;
  border-top: 1px solid rgba(201, 213, 226, 0.2);
}

.foot-row {
  display: flex;
  align-items: center;
  gap: 28px;
  flex-wrap: wrap;
  justify-content: space-between;
}

.foot-logo {
  display: inline-flex;
  align-items: center;
  gap: 12px;
  text-decoration: none;
  color: #fff;
}

.foot-logo .lg-i {
  width: 200px;
  height: 52px;
}

.foot-row p {
  flex: 1;
  min-width: 240px;
}

.mail {
  color: #fff;
  text-decoration: none;
  font-weight: 600;
}

.mail:hover {
  color: var(--lime);
}

.to-top {
  color: #fff;
  text-decoration: none;
  font-weight: 600;
}

.to-top:hover {
  color: var(--lime);
}
</style>

const nav=document.getElementById('nav');
const onScroll=()=>nav.classList.toggle('stuck',scrollY>40);
addEventListener('scroll',onScroll,{passive:true});onScroll();

const phone=document.getElementById('phone');
new IntersectionObserver((es,o)=>es.forEach(e=>{if(e.isIntersecting){phone.classList.add('go');o.disconnect()}}),{threshold:.35}).observe(phone);

document.querySelectorAll('.problem .prob-grid>*,.sc,.join-card,.card,.steps li,.compare-grid>div,.trust-list li,.join-inner>*,.app-text>*').forEach(el=>el.classList.add('rv'));
const ro=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting){e.target.classList.add('in');ro.unobserve(e.target)}}),{threshold:.1});
document.querySelectorAll('.rv').forEach(el=>ro.observe(el));

const form=document.getElementById('form'),msg=document.getElementById('msg'),em=document.getElementById('email');
form.addEventListener('submit',e=>{
  e.preventDefault();
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(em.value.trim())){msg.textContent='Проверь адрес: похоже, в нём опечатка.';em.focus();return}
  msg.textContent='Готово. Напишем, когда откроем доступ.';form.reset();
});

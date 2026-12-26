import {icon,esc} from './ui.js';

const root=document.querySelector('#app');
let session;
try {
  const response=await fetch('/api/auth/session',{headers:{Accept:'application/json'}});
  if (!response.ok) throw Error('本地服务没有返回会话信息。');
  session=await response.json();
} catch {
  root.innerHTML=`<div class="auth-page"><section class="auth-card"><div class="auth-brand"><span>${icon('logo',24)}</span>简历工坊</div><h1>无法连接本地服务</h1><p>请确认应用仍在运行，然后刷新这个页面。</p></section></div>`;
  throw new Error('无法连接本地服务');
}

if (session.multi && !session.authenticated) {
  let mode=session.hasUsers?'login':'register';
  const render=()=>{
    const register=mode==='register';
    root.innerHTML=`<div class="auth-page"><section class="auth-card">
      <div class="auth-brand"><span>${icon('logo',24)}</span>简历工坊</div>
      <p class="auth-kicker">本地多用户模式</p>
      <h1>${register?'创建本地账号':'登录本地账号'}</h1>
      <p class="auth-intro">账号和简历都只保存在这台电脑上。每个账号有自己的简历、资料和 API 设置，不会互相混在一起。</p>
      <form id="auth-form" class="auth-form">
        ${register?'<label class="field"><span>显示名称（选填）</span><input id="auth-name" name="name" maxlength="60" placeholder="例如 小林" autocomplete="name"></label>':''}
        <label class="field"><span>用户名</span><input id="auth-username" name="username" required minlength="3" maxlength="40" pattern="[a-z0-9][a-z0-9_.-]{2,39}" autocomplete="username" placeholder="小写字母、数字或 . _ -"></label>
        <label class="field"><span>密码</span><input id="auth-password" name="password" type="password" required minlength="8" autocomplete="${register?'new-password':'current-password'}" placeholder="至少 8 位"></label>
        <p id="auth-error" class="warning" role="alert" hidden></p>
        <button class="button primary auth-submit" type="submit">${register?'创建账号':'登录'}</button>
      </form>
      ${session.hasUsers?`<button class="auth-switch text-link" type="button" data-auth-switch>${register?'已有本地账号？去登录':'没有账号？创建本地账号'}</button>`:''}
      <p class="auth-note">这是本地账号，不需要邮箱、手机号或联网注册。忘记密码可由本机管理员重置本地数据目录。</p>
    </section></div>`;
    const form=root.querySelector('#auth-form');
    const error=root.querySelector('#auth-error');
    form?.addEventListener('submit',async event=>{
      event.preventDefault();
      error.hidden=true;
      const submit=form.querySelector('button[type=submit]');
      submit.disabled=true;
      const payload={
        username:form.querySelector('#auth-username').value.trim().toLowerCase(),
        password:form.querySelector('#auth-password').value,
        name:form.querySelector('#auth-name')?.value.trim()||''
      };
      try {
        const response=await fetch(register?'/api/auth/register':'/api/auth/login',{
          method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)
        });
        const result=await response.json().catch(()=>({}));
        if (!response.ok) throw Error(result.error||'操作失败。');
        location.reload();
      } catch (errorValue) {
        error.textContent=errorValue.message||'操作失败，请重试。';
        error.hidden=false;
        submit.disabled=false;
      }
    });
    root.querySelector('[data-auth-switch]')?.addEventListener('click',()=>{
      if (!session.hasUsers) return;
      mode=register?'login':'register';
      render();
    });
    root.querySelector('#auth-username')?.focus();
  };
  render();
  await new Promise(()=>{});
}

window.__RESUME_SESSION__=session;
try {
  await import('./app.js');
} catch (error) {
  console.error(error);
  root.innerHTML=`<div class="auth-page"><section class="auth-card"><div class="auth-brand"><span>${icon('logo',24)}</span>简历工坊</div><h1>页面加载失败</h1><p>${esc(error?.message||'请刷新页面重试。')}</p></section></div>`;
}

const TRAINER_MANAGEMENT_URL = `${SUPABASE_URL}/functions/v1/trainer-management`;

function escapeTrainerText(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[char]);
}

async function callTrainerManagement(action, details = {}) {
  const { data: sessionData, error: sessionError } = await supabaseClient.auth.getSession();
  if (sessionError) throw sessionError;
  const accessToken = sessionData.session?.access_token;
  const response = await fetch(TRAINER_MANAGEMENT_URL, {
    method: 'POST',
    headers: {
      apikey: SUPABASE_PUBLISHABLE_KEY,
      'Content-Type': 'application/json',
      ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {})
    },
    body: JSON.stringify({ action, ...details })
  });
  const responseText = await response.text();
  let result = {};
  if (responseText) {
    try {
      result = JSON.parse(responseText);
    } catch {
      if (!response.ok) throw new Error(responseText.slice(0, 300));
      throw new Error(`서버 응답 형식이 올바르지 않습니다. (HTTP ${response.status})`);
    }
  }
  if (!response.ok) {
    const errorMessage = result && typeof result === 'object'
      ? [
          result.error,
          result.message,
          result.msg,
          result.error && result.error.message
        ].find(message => typeof message === 'string' && message.trim())
      : '';
    throw new Error(errorMessage || `요청을 처리하지 못했습니다. (HTTP ${response.status})`);
  }
  if (!result || typeof result !== 'object') {
    throw new Error(`서버 응답 형식이 올바르지 않습니다. (HTTP ${response.status})`);
  }
  return result;
}

function closeTrainerApplications() {
  document.getElementById('trainer-app-modal').classList.add('hidden');
}

async function openTrainerApplications() {
  if (currentRole !== 'admin') return;
  document.getElementById('trainer-app-modal').classList.remove('hidden');
  await renderTrainerApplications();
}

async function renderTrainerApplications() {
  const container = document.getElementById('trainer-app-list');
  container.innerHTML = '<p class="text-sm text-slate-500 text-center py-8">신청 목록을 불러오는 중입니다.</p>';
  try {
    const { applications } = await callTrainerManagement('list-applications');
    if (!applications.length) {
      container.innerHTML = '<p class="text-sm text-slate-500 text-center py-8">아직 접수된 가입 신청이 없습니다.</p>';
      return;
    }
    const statuses = {
      pending: ['bg-amber-100 text-amber-800', '승인 대기'],
      approved: ['bg-emerald-100 text-emerald-800', '승인 완료'],
      rejected: ['bg-rose-100 text-rose-700', '거절']
    };
    container.innerHTML = applications.map(app => {
      const badge = statuses[app.status] || statuses.pending;
      return `<article class="border border-slate-200 rounded-xl p-4 mb-3 bg-white">
        <div class="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div class="min-w-0">
            <div class="flex items-center gap-2 flex-wrap">
              <strong class="text-base text-slate-900">${escapeTrainerText(app.name)}</strong>
              <span class="px-2 py-0.5 rounded-md text-[11px] font-bold ${badge[0]}">${badge[1]}</span>
            </div>
            <p class="text-sm text-slate-600 mt-1">이메일: ${escapeTrainerText(app.email || '미등록')}</p>
            <p class="text-sm text-slate-600">연락처: ${escapeTrainerText(app.phone)}</p>
            <p class="text-sm text-slate-600">센터: ${escapeTrainerText(app.center)}</p>
            ${app.note ? `<p class="text-xs text-slate-500 mt-2 bg-slate-50 rounded-lg px-3 py-2">${escapeTrainerText(app.note)}</p>` : ''}
            <p class="text-[11px] text-slate-400 mt-2">신청일시: ${new Date(app.created_at).toLocaleString('ko-KR')}</p>
          </div>
          ${app.status === 'pending'
            ? app.user_id
              ? `<div class="flex gap-2 shrink-0">
                  <button type="button" data-application-action="approve" data-id="${escapeTrainerText(app.id)}" class="px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold">승인</button>
                  <button type="button" data-application-action="reject" data-id="${escapeTrainerText(app.id)}" class="px-3 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 rounded-lg text-xs font-bold">거절</button>
                </div>`
              : '<p class="text-xs font-bold text-amber-700">로그인 계정이 연결되지 않아 승인할 수 없습니다. 새 가입 신청이 필요합니다.</p>'
            : ''}
        </div>
      </article>`;
    }).join('');
  } catch (error) {
    container.innerHTML = `<p class="text-sm text-rose-700 text-center py-8">${escapeTrainerText(error.message)}</p>`;
  }
}

async function approveTrainerApplication(applicationId) {
  try {
    await callTrainerManagement('approve-application', { applicationId });
    showToast('트레이너 가입을 승인했습니다. 해당 트레이너는 이제 로그인할 수 있습니다.');
    await renderTrainerApplications();
  } catch (error) {
    showToast(error.message || '가입 승인에 실패했습니다.', true);
  }
}

async function rejectTrainerApplication(applicationId) {
  try {
    await callTrainerManagement('reject-application', { applicationId });
    showToast('가입 신청을 거절했습니다.');
    await renderTrainerApplications();
  } catch (error) {
    showToast(error.message || '가입 거절에 실패했습니다.', true);
  }
}

function closeTrainerAccounts() {
  document.getElementById('trainer-account-modal').classList.add('hidden');
}

async function openTrainerAccounts() {
  if (currentRole !== 'admin') return;
  document.getElementById('trainer-account-modal').classList.remove('hidden');
  await renderTrainerAccounts();
}

async function createTrainerAccount() {
  await openTrainerAccounts();
}

async function renderTrainerAccounts() {
  const container = document.getElementById('trainer-account-list');
  container.innerHTML = '<p class="text-sm text-slate-500 text-center py-8">트레이너 계정을 불러오는 중입니다.</p>';
  try {
    const { trainers } = await callTrainerManagement('list-trainers');
    if (!trainers.length) {
      container.innerHTML = '<p class="text-sm text-slate-500 text-center py-8">관리할 트레이너 계정이 없습니다.</p>';
      return;
    }
    container.innerHTML = trainers.map(trainer => {
      const status = trainer.active
        ? '<span class="px-2 py-0.5 rounded-md text-[11px] font-bold bg-emerald-100 text-emerald-800">사용 중</span>'
        : '<span class="px-2 py-0.5 rounded-md text-[11px] font-bold bg-rose-100 text-rose-700">접근 중지</span>';
      return `<article class="border border-slate-200 rounded-xl p-4 mb-3 bg-white" data-trainer-id="${escapeTrainerText(trainer.id)}">
        <div class="flex items-center gap-2 flex-wrap mb-3">
          <strong class="text-base text-slate-900">${escapeTrainerText(trainer.name || '트레이너')}</strong>${status}
          <span class="text-xs text-slate-500">${escapeTrainerText(trainer.center || '')}</span>
        </div>
        <div class="grid sm:grid-cols-2 gap-3">
          <label class="text-xs font-bold text-slate-600">이메일 (로그인 ID)
            <input data-field="email" type="email" value="${escapeTrainerText(trainer.email)}" required class="mt-1 w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-normal" />
          </label>
          <label class="text-xs font-bold text-slate-600">연락처
            <input data-field="phone" type="tel" value="${escapeTrainerText(trainer.phone || '')}" maxlength="20" class="mt-1 w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-normal" />
          </label>
        </div>
        <p class="text-xs text-slate-500 mt-2">비밀번호는 조회할 수 없습니다. 변경이 필요한 경우 재설정 링크를 이메일로 보냅니다.</p>
        <div class="flex flex-wrap gap-2 mt-3">
          <button type="button" data-account-action="save" class="px-3 py-2 bg-[#1e3a5f] text-white rounded-lg text-xs font-bold">계정 정보 저장</button>
          <button type="button" data-account-action="reset" class="px-3 py-2 bg-slate-100 text-slate-700 rounded-lg text-xs font-bold">비밀번호 재설정 메일</button>
          <button type="button" data-account-action="${trainer.active ? 'revoke' : 'restore'}" class="px-3 py-2 ${trainer.active ? 'bg-rose-50 text-rose-700' : 'bg-emerald-50 text-emerald-700'} rounded-lg text-xs font-bold">${trainer.active ? '접근 권한 박탈' : '접근 권한 복구'}</button>
        </div>
      </article>`;
    }).join('');
  } catch (error) {
    container.innerHTML = `<p class="text-sm text-rose-700 text-center py-8">${escapeTrainerText(error.message)}</p>`;
  }
}

async function handleTrainerAccountAction(button) {
  const card = button.closest('[data-trainer-id]');
  const id = card.dataset.trainerId;
  const action = button.dataset.accountAction;
  try {
    if (action === 'save') {
      const email = card.querySelector('[data-field="email"]').value.trim().toLowerCase();
      const phone = card.querySelector('[data-field="phone"]').value.trim();
      const result = await callTrainerManagement('update-trainer', { userId: id, email, phone });
      showToast(result.emailConfirmationRequired
        ? '계정 정보를 저장했습니다. 새 이메일 주소에서 변경 확인을 완료해야 합니다.'
        : '트레이너 계정 정보를 저장했습니다.');
    } else if (action === 'reset') {
      if (!window.confirm('등록된 이메일 주소로 비밀번호 재설정 메일을 보낼까요?')) return;
      await callTrainerManagement('send-password-reset', { userId: id });
      showToast('비밀번호 재설정 메일을 보냈습니다.');
    } else if (action === 'revoke') {
      if (!window.confirm('이 트레이너의 로그인을 중지할까요?')) return;
      await callTrainerManagement('revoke-trainer', { userId: id });
      showToast('트레이너의 접근 권한을 중지했습니다.');
    } else if (action === 'restore') {
      await callTrainerManagement('restore-trainer', { userId: id });
      showToast('트레이너의 접근 권한을 복구했습니다.');
    }
    await renderTrainerAccounts();
  } catch (error) {
    showToast(error.message || '계정 변경에 실패했습니다.', true);
  }
}

window.openTrainerApplications = openTrainerApplications;
window.closeTrainerApplications = closeTrainerApplications;
window.renderTrainerApplications = renderTrainerApplications;
window.approveTrainerApplication = approveTrainerApplication;
window.rejectTrainerApplication = rejectTrainerApplication;
window.openTrainerAccounts = openTrainerAccounts;
window.closeTrainerAccounts = closeTrainerAccounts;
window.createTrainerAccount = createTrainerAccount;

document.addEventListener('click', event => {
  if (!(event.target instanceof Element)) return;
  const applicationButton = event.target.closest('[data-application-action]');
  if (applicationButton) {
    const action = applicationButton.dataset.applicationAction;
    if (action === 'approve') approveTrainerApplication(applicationButton.dataset.id);
    if (action === 'reject') rejectTrainerApplication(applicationButton.dataset.id);
    return;
  }
  const accountButton = event.target.closest('[data-account-action]');
  if (accountButton) handleTrainerAccountAction(accountButton);
});

window.addEventListener('storage', event => {
  if (event.key === 'trainerApplicationUpdated' && event.newValue && currentRole === 'admin') {
    openTrainerApplications();
  }
});

if ('BroadcastChannel' in window) {
  const trainerApplicationChannel = new BroadcastChannel('trainer-applications');
  trainerApplicationChannel.addEventListener('message', () => {
    if (currentRole === 'admin') openTrainerApplications();
  });
}

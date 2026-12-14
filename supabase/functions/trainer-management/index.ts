import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
const adminEmail = "eic000123@gmail.com";
const resetRedirectTo = "https://whothatso.github.io/whothatso/reset-password.html";
const allowedOrigins = new Set([
  "https://whothatso.github.io",
  "http://localhost:8000",
  "http://127.0.0.1:8000",
  "http://localhost:8765",
  "http://127.0.0.1:8765",
]);

const serviceClient = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

type AuthApprovalAttributes = {
  email_confirm?: boolean;
  ban_duration?: string;
};

function jsonResponse(body: unknown, status = 200, origin = "") {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Headers": "authorization, apikey, content-type",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Vary": "Origin",
    },
  });
}

function requiredString(value: unknown, field: string, maxLength: number) {
  if (typeof value !== "string") throw new Error(`${field} 값이 필요합니다.`);
  const result = value.trim();
  if (!result || result.length > maxLength) throw new Error(`${field} 값을 확인해 주세요.`);
  return result;
}

function validEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value.length <= 254;
}

function getErrorMessage(error: unknown) {
  if (error instanceof Error) return error.message;
  if (typeof error === "string" && error.trim()) return error;
  if (typeof error === "object" && error !== null && "message" in error && typeof error.message === "string") {
    return error.message;
  }
  return "요청을 처리하지 못했습니다.";
}

async function requireAdministrator(request: Request) {
  const authorization = request.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) {
    throw new Error("관리자 로그인이 필요합니다.");
  }
  const token = authorization.slice("Bearer ".length);
  const authClient = createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data, error } = await authClient.auth.getUser(token);
  if (error || data.user?.email?.toLowerCase() !== adminEmail) {
    throw new Error("관리자 권한이 없습니다.");
  }
  return data.user;
}

async function setProfile(userId: string, updates: Record<string, unknown>) {
  const { data, error } = await serviceClient
    .from("profiles")
    .update(updates)
    .eq("id", userId)
    .select("id")
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("트레이너 프로필을 찾을 수 없습니다.");
}

async function setTrainerApproval(userId: string, approved: boolean, attributes: AuthApprovalAttributes = {}) {
  const { data, error: userError } = await serviceClient.auth.admin.getUserById(userId);
  if (userError) throw userError;
  const { error } = await serviceClient.auth.admin.updateUserById(userId, {
    ...attributes,
    app_metadata: { ...data.user.app_metadata, trainer_approved: approved },
  });
  if (error) throw error;
}

async function listTrainerAccounts() {
  const profiles: Array<{ id: string; role: string; trainer_name: string | null; active: boolean }> = [];
  const usersById = new Map<string, { id: string; email?: string; phone: string }>();
  let page = 1;
  while (true) {
    const { data, error } = await serviceClient.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    const users = data.users;
    if (!users.length) break;
    for (const user of users) {
      usersById.set(user.id, {
        id: user.id,
        email: user.email,
        phone: typeof user.user_metadata?.phone === "string" ? user.user_metadata.phone : "",
      });
    }
    const { data: rows, error: profileError } = await serviceClient
      .from("profiles")
      .select("id,role,trainer_name,active")
      .eq("role", "trainer")
      .in("id", users.map((user) => user.id));
    if (profileError) throw profileError;
    profiles.push(...(rows ?? []));
    if (users.length < 1000) break;
    page++;
  }

  if (!profiles.length) return [];
  const ids = profiles.map((profile) => profile.id);
  const { data: applications, error: applicationError } = await serviceClient
    .from("trainer_applications")
    .select("user_id,email,phone,center,status")
    .in("user_id", ids);
  if (applicationError) throw applicationError;
  const applicationsByUser = new Map((applications ?? []).map((application) => [application.user_id, application]));

  return profiles.map((profile) => {
    const user = usersById.get(profile.id);
    const application = applicationsByUser.get(profile.id);
    return {
      id: profile.id,
      name: profile.trainer_name ?? "",
      email: application?.email ?? user?.email ?? "",
      phone: application?.phone ?? user?.phone ?? "",
      center: application?.center ?? "",
      active: Boolean(profile.active),
      approved: !application || application.status === "approved",
    };
  }).filter((account) => account.email && account.approved);
}

Deno.serve(async (request) => {
  const origin = request.headers.get("Origin") ?? "";
  if (origin && !allowedOrigins.has(origin)) return jsonResponse({ error: "허용되지 않은 요청 출처입니다." }, 403);
  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Headers": "authorization, apikey, content-type",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Vary": "Origin",
      },
    });
  }
  if (request.method !== "POST") return jsonResponse({ error: "지원하지 않는 요청입니다." }, 405, origin);

  let action = "unknown";
  try {
    const body = await request.json();
    action = requiredString(body.action, "요청", 40);
    const administrator = await requireAdministrator(request);

    if (action === "list-applications") {
      const { data, error } = await serviceClient
        .from("trainer_applications")
        .select("id,user_id,name,phone,email,center,note,status,created_at")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return jsonResponse({ applications: data ?? [] }, 200, origin);
    }

    if (action === "list-trainers") {
      return jsonResponse({ trainers: await listTrainerAccounts() }, 200, origin);
    }

    if (action === "approve-application" || action === "reject-application") {
      const applicationId = requiredString(body.applicationId, "신청 ID", 100);
      const { data: application, error } = await serviceClient
        .from("trainer_applications")
        .select("id,user_id,name,status")
        .eq("id", applicationId)
        .single();
      if (error) throw error;
      if (!application.user_id) throw new Error("이 신청은 계정과 연결되어 있지 않습니다. 신청자가 새 가입 양식을 제출해야 합니다.");
      if (action === "approve-application") {
        await setProfile(application.user_id, {
          role: "trainer",
          trainer_name: application.name,
          active: true,
        });
        try {
          await setTrainerApproval(application.user_id, true, {
            email_confirm: true,
            ban_duration: "none",
          });
        } catch (authError) {
          await setProfile(application.user_id, { active: false });
          throw authError;
        }
        const { error: updateError } = await serviceClient
          .from("trainer_applications")
          .update({ status: "approved", reviewed_at: new Date().toISOString(), reviewed_by: administrator.email })
          .eq("id", applicationId);
        if (updateError) {
          await setProfile(application.user_id, { active: false });
          await setTrainerApproval(application.user_id, false, { ban_duration: "876000h" });
          throw updateError;
        }
      } else {
        await setProfile(application.user_id, { active: false });
        await setTrainerApproval(application.user_id, false, { ban_duration: "876000h" });
        const { error: updateError } = await serviceClient
          .from("trainer_applications")
          .update({ status: "rejected", reviewed_at: new Date().toISOString(), reviewed_by: administrator.email })
          .eq("id", applicationId);
        if (updateError) throw updateError;
      }
      return jsonResponse({ success: true }, 200, origin);
    }

    const userId = requiredString(body.userId, "계정 ID", 100);
    const applicationResult = await serviceClient
      .from("trainer_applications")
      .select("id,user_id,email,phone,status")
      .eq("user_id", userId)
      .maybeSingle();
    if (applicationResult.error) throw applicationResult.error;
    const application = applicationResult.data;
    if (application && application.status !== "approved") {
      throw new Error("승인 완료된 트레이너 계정만 관리할 수 있습니다.");
    }

    if (action === "update-trainer") {
      const email = requiredString(body.email, "이메일", 254).toLowerCase();
      const phone = requiredString(body.phone, "연락처", 20);
      if (!validEmail(email)) throw new Error("올바른 이메일 주소를 입력해 주세요.");
      const { data: currentUser, error: userError } = await serviceClient.auth.admin.getUserById(userId);
      if (userError) throw userError;
      const emailChanged = currentUser.user.email?.toLowerCase() !== email;
      const { error: authError } = await serviceClient.auth.admin.updateUserById(userId, {
        ...(emailChanged ? { email, email_confirm: false } : {}),
        user_metadata: { ...currentUser.user.user_metadata, phone },
      });
      if (authError) throw authError;
      await setProfile(userId, { email });
      if (application) {
        const { error: updateError } = await serviceClient
          .from("trainer_applications")
          .update({ ...(emailChanged ? { email } : {}), phone })
          .eq("user_id", userId);
        if (updateError) throw updateError;
      }
      return jsonResponse({ success: true, emailConfirmationRequired: emailChanged }, 200, origin);
    }

    if (action === "revoke-trainer") {
      await setProfile(userId, { active: false });
      await setTrainerApproval(userId, false, { ban_duration: "876000h" });
      return jsonResponse({ success: true }, 200, origin);
    }

    if (action === "restore-trainer") {
      if (application && application.status !== "approved") {
        throw new Error("승인 완료된 트레이너만 접근 권한을 복구할 수 있습니다.");
      }
      await setTrainerApproval(userId, true, { ban_duration: "none" });
      await setProfile(userId, { active: true });
      return jsonResponse({ success: true }, 200, origin);
    }

    if (action === "send-password-reset") {
      const { data: userData, error: userError } = await serviceClient.auth.admin.getUserById(userId);
      if (userError) throw userError;
      if (!userData.user.email) throw new Error("계정 이메일이 등록되어 있지 않습니다.");
      const publicClient = createClient(supabaseUrl, anonKey, {
        auth: { autoRefreshToken: false, persistSession: false },
      });
      const { error } = await publicClient.auth.resetPasswordForEmail(userData.user.email, {
        redirectTo: resetRedirectTo,
      });
      if (error) throw error;
      return jsonResponse({ success: true }, 200, origin);
    }

    return jsonResponse({ error: "알 수 없는 요청입니다." }, 400, origin);
  } catch (error) {
    const message = getErrorMessage(error);
    console.error("trainer-management request failed", { action, message });
    const status = message.includes("관리자 로그인이 필요") || message.includes("관리자 권한") ? 403 : 400;
    return jsonResponse({ error: message }, status, origin);
  }
});

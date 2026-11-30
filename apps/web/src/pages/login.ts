import { customerLoginSchema, givenName, registerSchema } from "@sct/shared";
import { accountApi } from "../api/endpoints.js";
import { ApiError } from "../api/http.js";
import { initAppShell } from "../layout/app-shell.js";
import { byId, param } from "../lib/dom.js";
import { html, mount } from "../lib/html.js";
import { currentCustomer, safeNext, setCurrentCustomer } from "../services/session.js";
import {
  applyServerErrors,
  formValues,
  liveValidation,
  textField,
  validateForm,
  type FieldRules
} from "../ui/forms.js";
import { icon } from "../ui/icons.js";
import { toast } from "../ui/toast.js";

initAppShell();

type Mode = "login" | "register";

const root = byId("auth-root");
const next = safeNext(param("next"));
const RULES: Record<Mode, FieldRules> = { login: customerLoginSchema.shape, register: registerSchema.shape };
let mode: Mode = param("mode") === "register" ? "register" : "login";
let submitting = false;

/** Lý do được đưa tới trang này (ví dụ từ giỏ hàng) — hiện một dòng giải thích. */
const reason = next.startsWith("cart")
  ? "Đăng nhập để hoàn tất đặt hàng — giỏ sách của bạn vẫn được giữ nguyên."
  : null;

function render() {
  const isLogin = mode === "login";
  mount(
    root,
    html`<div class="auth__card panel">
      <div class="tabs auth__tabs" role="tablist" aria-label="Đăng nhập hoặc đăng ký">
        <button class="tab ${isLogin ? "is-active" : ""}" type="button" role="tab" aria-selected="${isLogin}" data-mode="login">Đăng nhập</button>
        <button class="tab ${isLogin ? "" : "is-active"}" type="button" role="tab" aria-selected="${!isLogin}" data-mode="register">Tạo tài khoản</button>
      </div>
      <h1 class="auth__title">${isLogin ? "Chào mừng bạn quay lại" : "Tạo tài khoản mới"}</h1>
      <p class="auth__sub">${
        reason ??
        (isLogin
          ? "Đăng nhập để đặt sách và theo dõi đơn hàng của bạn."
          : "Chỉ mất một phút — để đặt sách, thanh toán online và theo dõi đơn.")
      }</p>
      <form class="auth__form" id="auth-form" novalidate>
        ${
          isLogin
            ? html`${textField("email", "Email", { type: "email", required: true, autocomplete: "email", placeholder: "ban@email.com" })}
                ${textField("password", "Mật khẩu", { type: "password", required: true, autocomplete: "current-password" })}`
            : html`${textField("name", "Họ và tên", { required: true, autocomplete: "name", placeholder: "Nguyễn Văn A" })}
                ${textField("email", "Email", { type: "email", required: true, autocomplete: "email", placeholder: "ban@email.com" })}
                ${textField("phone", "Số điện thoại", { type: "tel", required: true, autocomplete: "tel", placeholder: "09xx xxx xxx" })}
                ${textField("password", "Mật khẩu", { type: "password", required: true, autocomplete: "new-password", hint: "Ít nhất 8 ký tự." })}`
        }
        <button class="btn btn--lg btn--block" type="submit" ${submitting ? "disabled" : ""}>
          ${submitting ? "Đang xử lý…" : isLogin ? "Đăng nhập" : "Tạo tài khoản"} ${submitting ? null : icon("arrow")}
        </button>
      </form>
      <p class="auth__switch">${
        isLogin
          ? html`Chưa có tài khoản? <button type="button" class="link-btn" data-mode="register">Tạo tài khoản</button>`
          : html`Đã có tài khoản? <button type="button" class="link-btn" data-mode="login">Đăng nhập</button>`
      }</p>
      <p class="secure-note">${icon("shield")} Mật khẩu được mã hoá, chúng tôi không bao giờ lưu mật khẩu gốc.</p>
    </div>`
  );
}

function setMode(m: Mode) {
  if (m === mode) return;
  mode = m;
  render();
  root.querySelector<HTMLInputElement>("input")?.focus();
}

async function submit(form: HTMLFormElement) {
  if (submitting || !validateForm(form, RULES[mode])) return;
  const values = formValues(form);
  submitting = true;
  const button = form.querySelector<HTMLButtonElement>("button[type=submit]");
  if (button) {
    button.disabled = true;
    button.textContent = "Đang xử lý…";
  }
  try {
    const customer =
      mode === "login"
        ? await accountApi.login({ email: values.email ?? "", password: values.password ?? "" })
        : await accountApi.register({
            name: values.name ?? "",
            email: values.email ?? "",
            phone: values.phone ?? "",
            password: values.password ?? ""
          });
    setCurrentCustomer(customer);
    if (button) button.textContent = `Chào ${givenName(customer.name)}! Đang chuyển trang…`;
    location.href = next;
  } catch (err) {
    submitting = false;
    if (button) {
      button.disabled = false;
      button.textContent = mode === "login" ? "Đăng nhập" : "Tạo tài khoản";
    }
    if (err instanceof ApiError && applyServerErrors(form, err.problem?.errors)) return;
    toast(err instanceof ApiError ? err.message : "Đã có lỗi không mong muốn. Vui lòng thử lại.", { type: "warn" });
  }
}

root.addEventListener("click", (e) => {
  const btn = (e.target as Element).closest<HTMLElement>("[data-mode]");
  if (btn) setMode(btn.dataset.mode === "register" ? "register" : "login");
});
root.addEventListener("submit", (e) => {
  e.preventDefault();
  void submit(e.target as HTMLFormElement);
});
// Kiểm tra theo bộ quy tắc của chế độ hiện tại (hai form có các trường khác nhau).
liveValidation(root, new Proxy({} as FieldRules, { get: (_t, key: string) => RULES[mode][key] }));

render();

// Đã đăng nhập rồi thì không cần ở trang này.
currentCustomer()
  .then((c) => {
    if (c) location.replace(next);
  })
  .catch(() => undefined);

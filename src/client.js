window.__ModuleLoader__.load({
	id: "@zhuyh-sai7n/dsh-plugin-manager",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
		let react = require("react");

		const css = ".pm-root{max-width:760px;color:var(--dsw-alias-label-primary);display:flex;flex-direction:column;gap:14px}.pm-title{margin:0;font-size:18px;font-weight:600}.pm-sub{margin:0;font-size:14px;font-weight:600}.pm-hint{color:var(--dsw-alias-label-tertiary);margin:0;font-size:12px;line-height:1.5}.pm-list{margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:8px}.pm-row{display:flex;align-items:center;justify-content:space-between;gap:12px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-3);border-radius:10px;padding:10px 14px}.pm-rowmain{display:flex;align-items:center;gap:10px;min-width:0}.pm-name{font-size:14px;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.pm-status{font-size:11px;font-weight:500;border-radius:999px;padding:1px 8px;white-space:nowrap}.pm-on{background:var(--dsw-alias-bg-module-platform);color:var(--dsw-alias-label-secondary)}.pm-off{background:rgba(128,128,128,.15);color:var(--dsw-alias-label-tertiary)}.pm-actions{display:flex;align-items:center;gap:12px}.pm-block{display:flex;flex-direction:column;gap:10px;border-top:1px solid var(--dsw-alias-border-l2);padding-top:14px}.pm-inline{display:flex;gap:8px}.pm-input{flex:1;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-3);height:34px;font:inherit;color:var(--dsw-alias-label-primary);border-radius:8px;padding:0 12px;font-size:13px}.pm-input:focus-visible{border-color:var(--dsw-alias-brand-primary);outline:none}.pm-btn{appearance:none;font:inherit;cursor:pointer;border:1px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-secondary);background:transparent;border-radius:8px;padding:6px 14px;font-size:13px;line-height:1.5}.pm-btn:disabled{opacity:.5;cursor:default}.pm-btn-primary{background:var(--dsw-alias-brand-primary);border-color:transparent;color:#fff}.pm-msg{font-size:12px;line-height:1.5}.pm-msg-error{color:var(--dsw-alias-label-error)}.pm-msg-info{color:var(--dsw-alias-label-secondary)}.pm-switch{position:relative;display:inline-block;width:40px;height:22px;flex:none}.pm-switch input{position:absolute;opacity:0;width:0;height:0}.pm-track{position:absolute;inset:0;background:var(--dsw-alias-border-l2);border-radius:999px;transition:background .16s;cursor:pointer}.pm-track:before{content:\"\";position:absolute;left:3px;top:3px;width:16px;height:16px;background:#fff;border-radius:50%;transition:transform .16s}.pm-switch input:checked+.pm-track{background:var(--dsw-alias-brand-primary)}.pm-switch input:checked+.pm-track:before{transform:translateX(18px)}.pm-switch input:focus-visible+.pm-track{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}.pm-ghost{color:var(--dsw-alias-label-tertiary);font-size:11px}";
		const tagId = "@zhuyh-sai7n/dsh-plugin-manager/manager.css";
		if (typeof document !== "undefined" && document.querySelector("style[data-plugin-css=" + JSON.stringify(tagId) + "]") === null) {
			const tag = document.createElement("style");
			tag.dataset.plugin = "@zhuyh-sai7n/dsh-plugin-manager";
			tag.dataset.pluginCss = tagId;
			tag.textContent = css;
			document.head.appendChild(tag);
		}

		function request(path, options) {
			return fetch(path, options).then(function (r) {
				return r.text().then(function (text) {
					let body = null;
					try { body = text ? JSON.parse(text) : {}; } catch (e) { body = { ok: false, error: "服务器返回非 JSON" }; }
					return { status: r.status, body: body };
				});
			});
		}

		function postJson(path, data) {
			return request(path, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify(data)
			});
		}

		function ManagerSection() {
			const [state, setState] = react.useState(null);
			const [draft, setDraft] = react.useState(null);
			const [busy, setBusy] = react.useState(false);
			const [message, setMessage] = react.useState(null);
			const [addName, setAddName] = react.useState("");
			const [schemeName, setSchemeName] = react.useState("");

			react.useEffect(function () {
				load();
			}, []);

			function load() {
				request("/plugin-manager/state").then(function (r) {
					if (r.status === 200 && r.body && r.body.ok) {
						setState(r.body);
						const d = {};
						for (const p of r.body.plugins || []) d[p.package] = p.enabled;
						setDraft(d);
					} else {
						setMessage({ kind: "error", text: (r.body && r.body.error) || "加载失败" });
					}
				});
			}

			async function applyNow() {
				if (draft === null) return;
				setBusy(true);
				setMessage(null);
				const r = await postJson("/plugin-manager/apply", { enabled: draft });
				setBusy(false);
				if (r.body && r.body.ok) {
					setMessage({ kind: "info", text: r.body.warning ? ("已应用，但有提示：" + r.body.warning) : "已应用，改动已热重载生效。" });
					load();
				} else {
					setMessage({ kind: "error", text: (r.body && r.body.error) || "应用失败" });
				}
			}

			async function addNow() {
				const pkg = addName.trim();
				if (!pkg) return;
				setBusy(true);
				setMessage({ kind: "info", text: "正在安装 " + pkg + " …（可能需要一段时间）" });
				const r = await postJson("/plugin-manager/add", { package: pkg });
				setBusy(false);
				setAddName("");
				if (r.body && r.body.ok) {
					setMessage({ kind: "info", text: "已添加 " + pkg + "（默认启用），重启 dsh web 后生效。" });
					load();
				} else {
					setMessage({ kind: "error", text: (r.body && r.body.error) || "添加失败" });
				}
			}

			async function saveSchemeNow() {
				const nm = schemeName.trim();
				if (!nm || draft === null) return;
				setBusy(true);
				const r = await postJson("/plugin-manager/scheme/save", { name: nm, enabled: draft });
				setBusy(false);
				setSchemeName("");
				if (r.body && r.body.ok) {
					setMessage({ kind: "info", text: "已保存方案：" + nm });
					load();
				} else {
					setMessage({ kind: "error", text: (r.body && r.body.error) || "保存失败" });
				}
			}

			async function switchSchemeNow(name) {
				setBusy(true);
				const r = await postJson("/plugin-manager/scheme/switch", { name: name });
				setBusy(false);
				if (r.body && r.body.ok) {
					setMessage({ kind: "info", text: "已切换到方案：" + name });
					load();
				} else {
					setMessage({ kind: "error", text: (r.body && r.body.error) || "切换失败" });
				}
			}

			async function deleteSchemeNow(name) {
				setBusy(true);
				const r = await postJson("/plugin-manager/scheme/delete", { name: name });
				setBusy(false);
				if (r.body && r.body.ok) {
					setMessage({ kind: "info", text: "已删除方案：" + name });
					load();
				} else {
					setMessage({ kind: "error", text: (r.body && r.body.error) || "删除失败" });
				}
			}

			if (state === null || draft === null) {
				return react.createElement("p", { className: "pm-hint" }, "加载中…");
			}

			const plugins = state.plugins || [];
			const schemes = state.schemes || {};
			const schemeNames = Object.keys(schemes).sort();

			const el = react.createElement;
			return el("div", { className: "pm-root" },
				el("h2", { className: "pm-title" }, "三方插件管理"),
				el("p", { className: "pm-hint" }, "管理当前 web profile 的第三方插件。开关改动后点击“应用”即热重载生效；新增插件需重启 dsh web。"),

				plugins.length === 0
					? el("p", { className: "pm-hint" }, "暂无第三方插件，可在下方添加。")
					: el("ul", { className: "pm-list" },
						plugins.map(function (p) {
							const enabled = draft[p.package] !== false;
							return el("li", { key: p.package, className: "pm-row" },
								el("div", { className: "pm-rowmain" },
									el("span", { className: "pm-name" }, p.package),
									el("span", { className: enabled ? "pm-status pm-on" : "pm-status pm-off" }, enabled ? "启用" : "关闭"),
									p.loaded ? null : el("span", { className: "pm-ghost" }, "未加载")
								),
								el("label", { className: "pm-switch" },
									el("input", {
										type: "checkbox",
										checked: enabled,
										disabled: busy,
										"aria-label": "启用 " + p.package,
										onChange: function (e) {
											setDraft(Object.assign({}, draft, { [p.package]: e.target.checked }));
										}
									}),
									el("span", { className: "pm-track" })
								)
							);
						})
					),

				el("div", { className: "pm-actions" },
					el("button", { type: "button", className: "pm-btn pm-btn-primary", disabled: busy, onClick: applyNow }, "应用"),
					message ? el("span", { className: message.kind === "error" ? "pm-msg pm-msg-error" : "pm-msg pm-msg-info", role: "status" }, message.text) : null
				),

				el("div", { className: "pm-block" },
					el("h3", { className: "pm-sub" }, "添加插件"),
					el("div", { className: "pm-inline" },
						el("input", {
							className: "pm-input",
							value: addName,
							placeholder: "输入包名，如 dsh-salary-cat",
							onChange: function (e) { setAddName(e.target.value); }
						}),
						el("button", { type: "button", className: "pm-btn", disabled: busy || addName.trim() === "", onClick: addNow }, "添加")
					),
					el("p", { className: "pm-hint" }, "等价于 dsh plugin --profile web add <包名>；添加后默认启用，重启 dsh web 生效。")
				),

				el("div", { className: "pm-block" },
					el("h3", { className: "pm-sub" }, "方案"),
					el("div", { className: "pm-inline" },
						el("input", {
							className: "pm-input",
							value: schemeName,
							placeholder: "方案名称",
							onChange: function (e) { setSchemeName(e.target.value); }
						}),
						el("button", { type: "button", className: "pm-btn", disabled: busy || schemeName.trim() === "", onClick: saveSchemeNow }, "保存当前为方案")
					),
					el("p", { className: "pm-hint" }, state.currentScheme ? ("当前方案：" + state.currentScheme) : "尚未选择方案"),
					schemeNames.length === 0
						? el("p", { className: "pm-hint" }, "暂无已保存的方案。")
						: el("ul", { className: "pm-list" },
							schemeNames.map(function (nm) {
								const current = nm === state.currentScheme;
								return el("li", { key: nm, className: "pm-row" },
									el("span", { className: "pm-name" }, nm + (current ? "（当前）" : "")),
									el("div", { className: "pm-inline" },
										el("button", { type: "button", className: "pm-btn", disabled: busy || current, onClick: function () { switchSchemeNow(nm); } }, "切换"),
										el("button", { type: "button", className: "pm-btn", disabled: busy, onClick: function () { deleteSchemeNow(nm); } }, "删除")
									)
								);
							})
						)
				)
			);
		}

		const inject = ["slots"];
		function apply(ctx) {
			ctx.slots.inject("settings.section", function () {
				return ctx.slots.register(
					{ name: "settings.section", id: "third-party-plugins", order: 30, label: function () { return "三方插件管理"; } },
					ManagerSection
				);
			});
		}
		exports.apply = apply;
		exports.inject = inject;
		return module.exports;
	}
});

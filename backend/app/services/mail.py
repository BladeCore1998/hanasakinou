import logging
import smtplib
import ssl
from email.message import EmailMessage
from email.utils import make_msgid
from html import escape
from pathlib import Path

from fastapi import HTTPException

from app.config import Settings
from app.services import tencent_ses

TEMPLATES = Path(__file__).resolve().parents[1] / "templates"
LAYOUT = (TEMPLATES / "mail.html").read_text(encoding="utf-8")
VERIFICATION = (TEMPLATES / "verification.html").read_text(encoding="utf-8")
REVIEW = (TEMPLATES / "review.html").read_text(encoding="utf-8")
REVIEW_NOTE = (TEMPLATES / "review-note.html").read_text(encoding="utf-8")
AVATAR = (TEMPLATES / "avatar.png").read_bytes()
GAMEPAD = (TEMPLATES / "gamepad.png").read_bytes()
REVIEW_REJECTED = "投稿已退回"
CODE_ACTIONS = {"register": "注册账号", "bind": "绑定邮箱", "reset": "重置密码"}


def _add_html(message: EmailMessage, body: str) -> EmailMessage:
    avatar_id = make_msgid(domain="hanasakinou.local")
    html = LAYOUT.format(
        subject=escape(str(message["Subject"])), avatar=avatar_id[1:-1], body=body
    )
    message.add_alternative(html, subtype="html")
    part = message.get_body(preferencelist=("html",))
    part.add_related(
        AVATAR, maintype="image", subtype="png", cid=avatar_id, disposition="inline"
    )
    return part


def verification_message(
    sender: str, address: str, purpose: str, code: str
) -> EmailMessage:
    action = CODE_ACTIONS[purpose]
    if purpose == "register":
        greeting = "初次见面，送你一朵小花！"
        prompt = "在注册页填好验证码，就来听我唱歌吧 ♪"
    elif purpose == "bind":
        greeting = "确认一下你的邮箱吧！"
        prompt = "请在「我的账号」中填写验证码，绑定后可用这个邮箱登录和找回密码。"
    else:
        greeting = "欢迎回来，等你好久啦！"
        prompt = "在找回密码页面填好验证码，就能设置新密码啦。"
    validity = "10 分钟内有效，仅可使用一次"
    caution = "请勿把验证码告诉任何人。\n如果不是你本人操作，请忽略这封邮件。"
    message = EmailMessage()
    message["From"] = sender
    message["To"] = address
    message["Subject"] = f"花咲浓Official · {action}验证码"
    message.set_content(
        f"花咲浓Official ✿ {greeting}\n{prompt}\n\n"
        f"{action}验证码：{code}\n{validity}\n\n{caution}\n"
    )
    body = VERIFICATION.format(
        greeting=greeting,
        prompt=prompt,
        action=action,
        code=escape(code),
        validity=validity,
        caution=caution.replace("\n", "<br>"),
    )
    _add_html(message, body)
    return message


def deliver(settings: Settings, address: str, purpose: str, code: str) -> None:
    if settings.mail_provider == "tencent_ses":
        subject = f"花咲浓Official · {CODE_ACTIONS[purpose]}验证码"
        tencent_ses.send_code(settings, address, subject, code)
        return
    _send(settings, verification_message(settings.mail_from, address, purpose, code))


def review_message(
    sender: str, address: str, title: str, result: str, reason: str
) -> EmailMessage:
    message = EmailMessage()
    message["From"] = sender
    message["To"] = address
    message["Subject"] = f"花咲浓Official · 小游戏{result}"
    if result == REVIEW_REJECTED:
        label = "退回原因"
        heading = "期待你的下一版 ♪"
        footer = (
            "到「小游戏」的「我的投稿」重新送审。\n"
            "只改封面或文字，选「编辑资料」。\n"
            "更新游戏文件，选「上传新版」。"
        )
    else:
        label = "管理员说明"
        heading = "查看和管理作品"
        footer = "登录后进入「小游戏」的「我的投稿」。"
    note = f"\n\n{label}\n{reason}" if reason else ""
    message.set_content(
        f"花咲浓Official · 小游戏投稿\n\n《{title}》{result}。{note}\n\n{heading}\n{footer}\n"
    )
    gamepad_id = make_msgid(domain="hanasakinou.local")
    comment = ""
    if reason:
        comment = REVIEW_NOTE.format(
            label=label, reason="<br>".join(escape(reason).splitlines())
        )
    body = REVIEW.format(
        result=escape(result),
        title=escape(title),
        note=comment,
        gamepad=gamepad_id[1:-1],
        heading=heading,
        footer=footer.replace("\n", "<br>"),
    )
    _add_html(message, body).add_related(
        GAMEPAD, maintype="image", subtype="png", cid=gamepad_id, disposition="inline"
    )
    return message


def send_review(settings: Settings, address: str, title: str, result: str, reason: str) -> None:
    """审核已提交，发信失败不能让管理员重复执行审核。"""
    try:
        if settings.mail_provider == "tencent_ses":
            label = "退回原因" if result == REVIEW_REJECTED else "管理员说明"
            tencent_ses.send_review(settings, address, title, result, label, reason)
        else:
            _send(settings, review_message(settings.mail_from, address, title, result, reason))
    except HTTPException as exc:
        logging.getLogger("uvicorn.error").warning("game_review_mail_failed status=%s", exc.status_code)


def _send(settings: Settings, message: EmailMessage) -> None:
    if not settings.smtp_host or not settings.mail_from:
        raise HTTPException(503, "站点暂未配置发信服务，请联系管理员")
    context = ssl.create_default_context()
    stage = "connect"
    try:
        if settings.smtp_security == "ssl":
            connection = smtplib.SMTP_SSL(
                settings.smtp_host, settings.smtp_port, timeout=5, context=context
            )
        else:
            connection = smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=5)
        with connection as server:
            if settings.smtp_security == "starttls":
                stage = "starttls"
                server.starttls(context=context)
            if settings.smtp_user:
                stage = "login"
                server.login(
                    settings.smtp_user, settings.smtp_password.get_secret_value()
                )
            stage = "send"
            server.send_message(message)
            stage = "quit"
    except (OSError, smtplib.SMTPException) as exc:
        # 原始 SMTP 响应可能包含收件地址。只记录阶段、异常类型和数字状态码。
        status = getattr(exc, "smtp_code", None)
        if isinstance(exc, smtplib.SMTPRecipientsRefused) and exc.recipients:
            status = next(iter(exc.recipients.values()))[0]
        logging.getLogger("uvicorn.error").warning(
            "smtp_failed stage=%s type=%s smtp_code=%s", stage, type(exc).__name__, status
        )
        raise HTTPException(503, "邮件暂时无法发送，请稍后再试") from exc

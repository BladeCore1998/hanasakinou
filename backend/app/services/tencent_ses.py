"""通过腾讯云 SES SendEmail 发送单收件人模板邮件。"""

import json
import logging
from html import escape

from fastapi import HTTPException
from tencentcloud.common.credential import Credential
from tencentcloud.common.exception.tencent_cloud_sdk_exception import TencentCloudSDKException
from tencentcloud.common.profile.client_profile import ClientProfile
from tencentcloud.common.profile.http_profile import HttpProfile
from tencentcloud.ses.v20201002 import models
from tencentcloud.ses.v20201002.ses_client import SesClient

from app.config import Settings

logger = logging.getLogger("uvicorn.error")
MAX_TEMPLATE_BYTES = 800


def _data(key: str, value: str) -> str:
    return json.dumps({key: escape(value, quote=False)}, ensure_ascii=False, separators=(",", ":"))


def review_data(title: str, result: str, label: str, reason: str) -> str:
    summary = f"《{' '.join(title.splitlines())}》{result}。"
    if not reason:
        return _data("review", summary)

    # 腾讯云按整个 TemplateData 的 UTF-8 字节数限长，保留完整标题和结果。
    prefix = f"{summary}\n\n{label}\n"
    data = _data("review", prefix + reason)
    if len(data.encode()) <= MAX_TEMPLATE_BYTES:
        return data
    lower, upper = 0, len(reason)
    while lower + 1 < upper:
        middle = (lower + upper) // 2
        if len(_data("review", prefix + reason[:middle] + "…").encode()) <= MAX_TEMPLATE_BYTES:
            lower = middle
        else:
            upper = middle
    return _data("review", prefix + reason[:lower] + "…")


def send_code(settings: Settings, address: str, subject: str, code: str) -> None:
    _send(settings, address, subject, settings.ses_code_template_id, _data("code", code))


def send_review(
    settings: Settings, address: str, title: str, result: str, label: str, reason: str
) -> None:
    _send(
        settings, address, f"花咲浓Official · 小游戏{result}", settings.ses_review_template_id,
        review_data(title, result, label, reason),
    )


def _send(
    settings: Settings, address: str, subject: str, template_id: int, template_data: str
) -> None:
    if not (settings.mail_from and settings.ses_secret_id and settings.ses_secret_key and template_id):
        logger.warning("ses_failed code=MissingConfiguration template_id=%s", template_id)
        raise HTTPException(503, "站点暂未配置发信服务，请联系管理员")

    request = models.SendEmailRequest()
    request.FromEmailAddress = f"花咲浓Official <{settings.mail_from}>"
    request.Destination = [address]
    request.Subject = subject
    request.TriggerType = 1
    request.Template = models.Template()
    request.Template.TemplateID = template_id
    request.Template.TemplateData = template_data
    try:
        credential = Credential(
            settings.ses_secret_id.get_secret_value(), settings.ses_secret_key.get_secret_value()
        )
        # 受理后超时也可能已投递，避免自动重发。
        profile = ClientProfile(httpProfile=HttpProfile(reqTimeout=5))
        response = SesClient(credential, settings.ses_region, profile).SendEmail(request)
    except TencentCloudSDKException as exc:
        # 原始错误消息可能含地址、密钥或模板参数。
        logger.warning(
            "ses_failed template_id=%s code=%s request_id=%s",
            template_id, exc.get_code(), exc.get_request_id(),
        )
        raise HTTPException(503, "邮件暂时无法发送，请稍后再试") from None
    if not response.MessageId:
        logger.warning(
            "ses_failed template_id=%s code=MissingMessageId request_id=%s",
            template_id, response.RequestId,
        )
        raise HTTPException(503, "邮件暂时无法发送，请稍后再试")

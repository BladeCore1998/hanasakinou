import secrets
from typing import Annotated, Literal

from pydantic import (
    BaseModel,
    ConfigDict,
    EmailStr,
    Field,
    SecretStr,
    StringConstraints,
    field_validator,
)

Title = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)
]
Label = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=20)
]


class Payload(BaseModel):
    model_config = ConfigDict(extra="forbid", from_attributes=True)


NewPassword = Annotated[SecretStr, Field(min_length=8, max_length=64)]
# 兼容旧账号已设置的 65 至 128 位密码。
CurrentPassword = Annotated[SecretStr, Field(min_length=8, max_length=128)]


class Credentials(Payload):
    username: str = Field(pattern=r"^[a-z0-9_]{3,32}$")
    password: NewPassword


class LoginData(Payload):
    username: str = Field(min_length=3, max_length=254)
    password: CurrentPassword


class PasswordChange(Payload):
    current_password: CurrentPassword
    new_password: NewPassword


class EmailInput(Payload):
    email: EmailStr = Field(max_length=254)

    @field_validator("email")
    @classmethod
    def normalize(cls, address: str) -> str:
        return address.lower()


class CodeRequest(EmailInput):
    purpose: Literal["register", "reset", "bind"]


CODE_DIGITS = 4


class VerifiedPassword(EmailInput):
    password: NewPassword
    code: SecretStr = Field(min_length=CODE_DIGITS, max_length=CODE_DIGITS)

    @field_validator("code")
    @classmethod
    def digits(cls, value: SecretStr) -> SecretStr:
        code = value.get_secret_value()
        if not code.isascii() or not code.isdigit():
            raise ValueError(f"请输入 {CODE_DIGITS} 位数字")
        return value


class Registration(VerifiedPassword):
    fallback_username: str | None = Field(default=None, pattern=r"^fan_[0-9a-f]{20}$")


class EmailBinding(VerifiedPassword):
    password: CurrentPassword


SongId = Annotated[str, Field(pattern=r"^[a-z0-9_-]{1,64}$")]


def new_song_id() -> str:
    return "song-" + secrets.token_hex(12)


class SongIn(Payload):
    id: SongId
    title: Title
    artist: Title
    language: Label
    cover: int = Field(ge=1, le=4)
    position: int = Field(default=100, ge=0, le=999999)
    pinned: bool = Field(default=False, strict=True)
    published: bool = Field(default=True, strict=True)
    release_id: str | None = Field(
        default=None, pattern=r"^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$"
    )


class SongWrite(SongIn):
    # 省略保留已有图片，null 移除，字符串替换。
    upload: str | None = Field(default=None, max_length=6990508)


class SongCreate(SongWrite):
    id: SongId = Field(default_factory=new_song_id)


class SongMove(Payload):
    target_id: SongId
    pinned: bool = Field(strict=True)


class SongStatus(Payload):
    pinned: bool | None = Field(default=None, strict=True)
    published: bool | None = Field(default=None, strict=True)


class RoleChange(Payload):
    admin: bool = Field(strict=True)


class DisplayName(Payload):
    nickname: Label

    @field_validator("nickname")
    @classmethod
    def visible_name(cls, name: str) -> str:
        if not name.isprintable():
            raise ValueError("昵称不能包含控制字符")
        return name


class ProfileChange(DisplayName):
    # 省略时保留当前头像，null 恢复默认头像。
    avatar: str | None = Field(default=None, max_length=6990508)


class ManagedProfile(DisplayName):
    reset_avatar: bool = Field(default=False, strict=True)


class AccountStatus(Payload):
    disabled: bool = Field(strict=True)


class SongOut(SongIn):
    demo: bool
    cover_hash: str | None


class SongEdit(SongWrite):
    # 旧页面没有快照，交由接口返回可读的冲突提示。
    original: SongOut | None = None


class Catalog(BaseModel):
    songs: list[SongOut]


class Viewer(BaseModel):
    email: str | None = None
    nickname: str | None = None
    avatar_url: str | None = None
    username: str | None = None
    admin: bool = False

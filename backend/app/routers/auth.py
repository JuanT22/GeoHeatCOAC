"""CU-001: inicio de sesión, perfil propio y administración de usuarios (RF-001, RF-013)."""
from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..config import CLAVE_DEMO, HORAS_SESION, MODO_DEMO
from ..database import get_db
from ..datos_semilla import USUARIOS
from ..models import Agencia, ReglaDeNegocio, Usuario
from ..schemas import LoginEntrada, UsuarioCrear, UsuarioEditar, UsuarioSalida
from ..services.auditoria import Actor, auditar
from ..services.seguridad import (
    ADMIN,
    autenticar,
    emitir_token,
    oficial_de,
    permisos_de,
    requiere,
    sincronizar_oficial,
    usuario_actual,
)
from ..services.territorio import obtener

router = APIRouter(prefix="/api")


def _perfil(db: Session, usuario: Usuario) -> dict:
    oficial = oficial_de(db, usuario)
    return {
        **UsuarioSalida.model_validate(usuario).model_dump(),
        "agencia": usuario.agencia.nombre_agencia if usuario.agencia else None,
        "oficial_id": oficial.id if oficial else None,
        "permisos": permisos_de(usuario.rol),
    }


# --- Sesión ---------------------------------------------------------------
@router.post("/auth/login", tags=["Autenticación"])
def iniciar_sesion(datos: LoginEntrada, request: Request, db: Session = Depends(get_db)) -> dict:
    usuario = autenticar(db, datos.username, datos.password, request.client.host if request.client else "")
    return {
        "access_token": emitir_token(usuario),
        "token_type": "bearer",
        "expira_en_segundos": HORAS_SESION * 3600,
        "usuario": _perfil(db, usuario),
    }


@router.get("/auth/me", tags=["Autenticación"])
def mi_perfil(usuario: Usuario = Depends(usuario_actual), db: Session = Depends(get_db)) -> dict:
    return _perfil(db, usuario)


@router.get("/auth/perfiles-demo", tags=["Autenticación"])
def perfiles_demo(db: Session = Depends(get_db)) -> list[dict]:
    """Cuentas para el acceso de 1 clic: el botón envía `username` y `password` a /auth/login."""
    if not MODO_DEMO:
        raise HTTPException(404, "El modo de demostración está desactivado")
    nombres = [u["username"] for u in USUARIOS]
    usuarios = db.scalars(select(Usuario).where(Usuario.username.in_(nombres), Usuario.activo).order_by(Usuario.id))
    return [
        {
            "username": u.username,
            "password": CLAVE_DEMO,
            "nombre_completo": u.nombre_completo,
            "cargo": u.cargo,
            "rol": u.rol,
            "agencia": u.agencia.nombre_agencia if u.agencia else None,
        }
        for u in usuarios
    ]


# --- Administración de usuarios -------------------------------------------
def _validar_agencia(db: Session, rol: str, agencia_id: int | None) -> None:
    if agencia_id is not None:
        obtener(db, Agencia, agencia_id)
    try:
        Usuario.validar_rol_agencia(rol, agencia_id)
    except ReglaDeNegocio as error:
        raise HTTPException(422, str(error)) from None


def _flush(db: Session) -> None:
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Ya existe un usuario con ese nombre de acceso") from None


@router.get("/usuarios", response_model=list[UsuarioSalida], tags=["Administración"])
def listar_usuarios(db: Session = Depends(get_db), _: Actor = Depends(requiere("usuarios:administrar"))):
    return db.scalars(select(Usuario).order_by(Usuario.id)).all()


@router.post("/usuarios", response_model=UsuarioSalida, status_code=201, tags=["Administración"])
def crear_usuario(
    datos: UsuarioCrear, db: Session = Depends(get_db), actor: Actor = Depends(requiere("usuarios:administrar"))
):
    _validar_agencia(db, datos.rol, datos.agencia_id)
    usuario = Usuario(**datos.model_dump(exclude={"password"}))
    usuario.establecer_clave(datos.password)
    db.add(usuario)
    _flush(db)
    sincronizar_oficial(db, usuario)
    auditar(db, actor, "CREACION", "Usuario", f"{usuario.username} ({usuario.rol})")
    db.commit()
    return usuario


@router.put("/usuarios/{id_}", response_model=UsuarioSalida, tags=["Administración"])
def editar_usuario(
    id_: int,
    datos: UsuarioEditar,
    db: Session = Depends(get_db),
    actor: Actor = Depends(requiere("usuarios:administrar")),
):
    """Las cuentas no se eliminan: se desactivan. Cambiar la contraseña o `activo: true` quita el bloqueo."""
    usuario = obtener(db, Usuario, id_)
    cambios = datos.model_dump(exclude_unset=True)
    if usuario is actor.perfil and (cambios.get("activo") is False or cambios.get("rol", ADMIN) != ADMIN):
        raise HTTPException(409, "No puede desactivar ni cambiar el rol de su propia cuenta")
    _validar_agencia(db, cambios.get("rol", usuario.rol), cambios.get("agencia_id", usuario.agencia_id))
    nombre_anterior, campos = usuario.nombre_completo, ", ".join(cambios) or "ninguno"
    estaba_bloqueado = usuario.bloqueo_activo()
    if clave := cambios.pop("password", None):
        usuario.establecer_clave(clave)
    if clave or cambios.get("activo"):
        usuario.reiniciar_intentos()
    for campo, valor in cambios.items():
        setattr(usuario, campo, valor)
    db.flush()
    db.refresh(usuario, ["agencia"])
    sincronizar_oficial(db, usuario, nombre_anterior)
    if estaba_bloqueado and not usuario.bloqueo_activo():
        auditar(db, actor, "CUENTA_DESBLOQUEADA", "Usuario", usuario.username)
    auditar(db, actor, "MODIFICACION", "Usuario", f"{usuario.username}: campos {campos}")
    db.commit()
    return usuario

"""AutenticacionControl (CU-001): contraseñas, tokens JWT, permisos por rol y alcance por agencia."""
from collections.abc import Callable
from datetime import datetime, timedelta, timezone

import jwt
from fastapi import Depends, HTTPException, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import CLAVE_DEMO, HORAS_SESION, MINUTOS_BLOQUEO, MODO_DEMO, SECRETO_JWT
from ..database import get_db
from ..models import HojaRutaSemanal, UbicacionOficialVivo, Usuario, clave_coincide, hashear_clave
from .auditoria import Actor, auditar

ADMIN, JEFE, OFICIAL, SUPERVISOR = "ADMIN_BI", "JEFE_AGENCIA", "OFICIAL_CREDITO", "SUPERVISOR_METODOLOGICO"
ROLES_CON_AGENCIA = Usuario.ROLES_CON_AGENCIA

# Única fuente de permisos. Consultar dashboard, mapa y simulador solo exige sesión (CU-004).
PERMISOS: dict[str, tuple[str, ...]] = {
    "prospectos:registrar": (ADMIN, OFICIAL),
    "prospectos:editar": (ADMIN, JEFE, OFICIAL),
    "prospectos:eliminar": (ADMIN,),
    "rutas:planificar": (ADMIN, JEFE),
    "campo:operar": (ADMIN, OFICIAL),
    "supervision:ver": (ADMIN, SUPERVISOR, JEFE),
    "territorio:administrar": (ADMIN,),
    "ingesta:procesar": (ADMIN,),
    "parametros:administrar": (ADMIN,),
    "usuarios:administrar": (ADMIN,),
    "bitacora:ver": (ADMIN,),
}


def permisos_de(rol: str) -> list[str]:
    return [permiso for permiso, roles in PERMISOS.items() if rol in roles]


# --- Contraseñas ----------------------------------------------------------
hashear = hashear_clave
_HASH_SENUELO = hashear("usuario-inexistente")


# --- Inicio de sesión -----------------------------------------------------
def autenticar(db: Session, username: str, clave: str, ip: str) -> Usuario:
    """Flujo principal y alternativos 3a (credenciales inválidas) y 3b (bloqueo tras 3 intentos).

    Las reglas (clave, bloqueo, conteo de intentos) son del modelo `Usuario`; aquí se orquestan con la bitácora.
    """
    usuario = db.scalars(select(Usuario).where(Usuario.username == username)).first()
    if usuario is None:
        clave_coincide(clave, _HASH_SENUELO)  # mismo tiempo de respuesta que con un usuario real
        auditar(db, Actor("desconocido", ip), "LOGIN_FALLIDO", "Usuario", "Usuario inexistente")
        db.commit()
        raise _credenciales_invalidas()

    actor = Actor(usuario.username, ip)
    if usuario.bloqueo_activo():
        raise HTTPException(423, f"Cuenta bloqueada por intentos fallidos hasta las {usuario.bloqueado_hasta:%H:%M}")

    if not usuario.credenciales_validas(clave, modo_demo=MODO_DEMO, clave_demo=CLAVE_DEMO):
        intento = usuario.registrar_intento_fallido()
        auditar(db, actor, "LOGIN_FALLIDO", "Usuario", f"{username}: intento {intento}")
        if usuario.bloqueo_activo():
            auditar(db, actor, "CUENTA_BLOQUEADA", "Usuario", f"{username}: {MINUTOS_BLOQUEO} minutos")
        db.commit()
        raise _credenciales_invalidas()

    usuario.registrar_acceso_exitoso()
    auditar(db, actor, "INICIO_SESION", "Usuario", f"{username} ({usuario.rol})")
    db.commit()
    return usuario


def _credenciales_invalidas() -> HTTPException:
    return HTTPException(401, "Usuario o contraseña incorrectos", headers={"WWW-Authenticate": "Bearer"})


def emitir_token(usuario: Usuario) -> str:
    emitido = datetime.now(timezone.utc)
    datos = {"sub": str(usuario.id), "rol": usuario.rol, "iat": emitido, "exp": emitido + timedelta(hours=HORAS_SESION)}
    return jwt.encode(datos, SECRETO_JWT, algorithm="HS256")


# --- Dependencias de FastAPI ----------------------------------------------
_bearer = HTTPBearer(auto_error=False, description="Token devuelto por POST /api/auth/login")


def usuario_actual(
    credenciales: HTTPAuthorizationCredentials | None = Depends(_bearer), db: Session = Depends(get_db)
) -> Usuario:
    """El rol y el estado se leen de la base: cambiarlos surte efecto sin esperar a que expire el token."""
    error = HTTPException(401, "Sesión no válida o expirada", headers={"WWW-Authenticate": "Bearer"})
    if credenciales is None:
        raise error
    try:
        datos = jwt.decode(
            credenciales.credentials, SECRETO_JWT, algorithms=["HS256"], options={"require": ["sub", "exp"]}
        )
        usuario = db.get(Usuario, int(datos["sub"]))
    except (jwt.InvalidTokenError, ValueError):
        raise error from None
    if usuario is None or not usuario.activo:
        raise error
    return usuario


def obtener_actor(request: Request, usuario: Usuario = Depends(usuario_actual)) -> Actor:
    return Actor(usuario.username, request.client.host if request.client else "", usuario)


def requiere(permiso: str) -> Callable[..., Actor]:
    roles = PERMISOS[permiso]

    def verificar(actor: Actor = Depends(obtener_actor)) -> Actor:
        if actor.perfil.rol not in roles:
            raise HTTPException(403, f"Su rol no tiene el permiso {permiso}")
        return actor

    return verificar


def exigir_agencia(actor: Actor, agencia_id: int) -> None:
    """Jefes y oficiales solo modifican datos de su propia agencia."""
    if actor.perfil.rol in ROLES_CON_AGENCIA and actor.perfil.agencia_id != agencia_id:
        raise HTTPException(403, "La operación corresponde a otra agencia")


def exigir_oficial(actor: Actor, oficial: UbicacionOficialVivo) -> None:
    """Un oficial solo reporta su propia posición y sus propios check-in."""
    if actor.perfil.rol == OFICIAL and oficial.usuario_id != actor.perfil.id:
        raise HTTPException(403, "Solo puede operar su propio recorrido")


# --- Usuarios -------------------------------------------------------------
def oficial_de(db: Session, usuario: Usuario) -> UbicacionOficialVivo | None:
    return db.scalars(select(UbicacionOficialVivo).where(UbicacionOficialVivo.usuario_id == usuario.id)).first()


def sincronizar_oficial(db: Session, usuario: Usuario, nombre_anterior: str | None = None) -> None:
    """Mantiene el registro de rastreo de un oficial: lo vincula o crea, y propaga cambios de nombre."""
    db.flush()
    oficial = oficial_de(db, usuario)
    if usuario.rol != OFICIAL:
        if oficial:
            oficial.usuario_id = None
        return
    homonimo = db.scalars(
        select(UbicacionOficialVivo).where(UbicacionOficialVivo.oficial_nombre == usuario.nombre_completo)
    ).first()
    if homonimo and homonimo is not oficial and (oficial or homonimo.usuario_id):
        raise HTTPException(409, f"Ya existe un oficial llamado {usuario.nombre_completo}")
    oficial = oficial or homonimo
    if oficial is None:
        oficial = UbicacionOficialVivo(
            oficial_nombre=usuario.nombre_completo, latitud=usuario.agencia.latitud, longitud=usuario.agencia.longitud
        )
        db.add(oficial)
    elif nombre_anterior and nombre_anterior != usuario.nombre_completo:
        for ruta in db.scalars(select(HojaRutaSemanal).where(HojaRutaSemanal.oficial_credito == nombre_anterior)):
            ruta.oficial_credito = usuario.nombre_completo
    oficial.oficial_nombre, oficial.usuario_id = usuario.nombre_completo, usuario.id
    oficial.agencia = usuario.agencia

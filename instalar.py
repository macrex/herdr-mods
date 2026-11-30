#!/usr/bin/env python3
"""Instala os mods no herdr-app e o plugin no herdr de terminal.

- Copia mods/ e layouts/ para a pasta do app (~/.config/herdr-app, ou
  $HERDR_APP_HOME).
- Liga o plugin tui/ no herdr de terminal (herdr plugin link), se ele existir.

Rode de novo depois de cada git pull. Não mexe no keys nem no config.toml.
"""
import json
import os
import shutil
import subprocess
import sys

RAIZ = os.path.dirname(os.path.abspath(__file__))
APP = os.environ.get("HERDR_APP_HOME") or os.path.join(os.path.expanduser("~"), ".config", "herdr-app")


def copiar_pasta(origem: str, destino: str) -> None:
    for nome in os.listdir(origem):
        o, d = os.path.join(origem, nome), os.path.join(destino, nome)
        if os.path.isdir(o):
            # copia por cima, sem apagar o que o app escreve na pasta (gpui-kit.d.ts, jsconfig.json)
            shutil.copytree(o, d, dirs_exist_ok=True)
        else:
            os.makedirs(destino, exist_ok=True)
            shutil.copy2(o, d)


def instalar_dependencias_da_ponte() -> None:
    """A ponte do mod conexao roda com node; só roda npm se o package.json pedir dependências."""
    pacote = os.path.join(RAIZ, "mods", "conexao", "ponte", "package.json")
    if not os.path.isfile(pacote):
        return
    with open(pacote, encoding="utf-8") as f:
        if not json.load(f).get("dependencies"):
            return
    npm = shutil.which("npm")
    if not npm:
        print("npm não encontrado: dependências da ponte não instaladas.")
        return
    destino = os.path.join(APP, "mods", "conexao", "ponte")
    r = subprocess.run([npm, "install", "--omit=dev"], cwd=destino, capture_output=True, text=True)
    print("dependências da ponte instaladas" if r.returncode == 0 else f"npm install da ponte falhou: {r.stderr.strip()}")


def main() -> int:
    if not os.path.isdir(APP):
        print(f"{APP} não existe: abra o herdr-app uma vez antes de instalar.")
        return 1
    copiar_pasta(os.path.join(RAIZ, "mods"), os.path.join(APP, "mods"))
    copiar_pasta(os.path.join(RAIZ, "layouts"), os.path.join(APP, "layouts"))
    print(f"mods e layout copiados para {APP}")
    instalar_dependencias_da_ponte()

    herdr = shutil.which("herdr")
    if not herdr:
        print("herdr de terminal não encontrado: plugin do popup não ligado.")
        return 0
    tui = os.path.join(RAIZ, "tui")
    lista = subprocess.run([herdr, "plugin", "list"], capture_output=True, text=True).stdout
    if "herdr-conversas" in lista:
        subprocess.run([herdr, "plugin", "unlink", "herdr-conversas"], capture_output=True)
    r = subprocess.run([herdr, "plugin", "link", tui], capture_output=True, text=True)
    print("plugin herdr-conversas ligado" if r.returncode == 0 else f"herdr plugin link falhou: {r.stderr.strip()}")
    return r.returncode


if __name__ == "__main__":
    sys.exit(main())

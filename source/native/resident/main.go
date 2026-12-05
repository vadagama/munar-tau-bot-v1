package main

import (
	"embed"
	"munartau.local/client/shell"
)

//go:embed all:dist
var assets embed.FS

func main() {
	shell.Run(assets, "Мунар Тау — Житель", "kz.munartau.resident")
}

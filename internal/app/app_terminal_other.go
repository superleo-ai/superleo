//go:build windows

package app

import "errors"

func (a *App) startPTYSession(_ string, _, _ int) (TermSession, error) {
	return TermSession{}, errors.New("embedded PTY terminal is not supported on Windows")
}

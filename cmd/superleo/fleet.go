package main

// Lightweight developer CLI subcommands that talk directly to the running
// SuperLeo desktop app over localhost RPC (127.0.0.1:43119 + ~/.superleo/auth.json):
//
//   superleo status
//   superleo run [-agent agy] [-cwd .] [-worktree] "<prompt>"
//   superleo handoff <source-agent> <target-agent> [instruction...]

import (
	"bytes"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"
)

func desktopRPCAddr() string {
	if v := strings.TrimSpace(os.Getenv("SUPERLEO_RPC_URL")); v != "" {
		return strings.TrimRight(v, "/")
	}
	return "http://127.0.0.1:43119"
}

func desktopRPCToken() (string, error) {
	home, err := os.UserHomeDir()
	if err != nil {
		return "", err
	}
	data, err := os.ReadFile(filepath.Join(home, ".superleo", "auth.json"))
	if err != nil {
		return "", fmt.Errorf("read ~/.superleo/auth.json: %w (is SuperLeo running?)", err)
	}
	var obj struct {
		Token string `json:"token"`
	}
	if err := json.Unmarshal(data, &obj); err != nil || obj.Token == "" {
		return "", fmt.Errorf("no token in ~/.superleo/auth.json")
	}
	return obj.Token, nil
}

func callDesktopRPC(method string, args any, out any) error {
	tok, err := desktopRPCToken()
	if err != nil {
		return err
	}
	if args == nil {
		args = []any{}
	}
	body, err := json.Marshal(args)
	if err != nil {
		return err
	}
	req, err := http.NewRequest(http.MethodPost, desktopRPCAddr()+"/api/rpc/"+method, bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+tok)
	req.Header.Set("Content-Type", "application/json")
	cli := &http.Client{Timeout: 30 * time.Second}
	resp, err := cli.Do(req)
	if err != nil {
		return fmt.Errorf("connect to SuperLeo (%s): %w", desktopRPCAddr(), err)
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(resp.Body)
	if resp.StatusCode >= 400 {
		return fmt.Errorf("%s: HTTP %d: %s", method, resp.StatusCode, strings.TrimSpace(string(raw)))
	}
	if out != nil && len(raw) > 0 {
		return json.Unmarshal(raw, out)
	}
	return nil
}

func runFleetStatus(args []string) int {
	fs := flag.NewFlagSet("status", flag.ContinueOnError)
	asJSON := fs.Bool("json", false, "output raw JSON")
	if err := fs.Parse(args); err != nil {
		return 2
	}
	var hosts []map[string]any
	var doc map[string]any
	var sessions []map[string]any
	if err := callDesktopRPC("Hosts", []any{}, &hosts); err != nil {
		fmt.Fprintln(os.Stderr, err)
		return 1
	}
	_ = callDesktopRPC("Doctor", []any{}, &doc)
	_ = callDesktopRPC("CodingSessions", []any{}, &sessions)
	if *asJSON {
		enc := json.NewEncoder(os.Stdout)
		enc.SetIndent("", "  ")
		_ = enc.Encode(map[string]any{"hosts": hosts, "doctor": doc, "sessions": sessions})
		return 0
	}
	var names []string
	for _, h := range hosts {
		if n, _ := h["name"].(string); n != "" {
			names = append(names, n)
		}
	}
	fmt.Printf("SuperLeo Fleet  hosts: %s\n", strings.Join(names, ", "))
	if doc != nil {
		fmt.Printf("Doctor          healthy=%v  ok=%v warn=%v fail=%v\n",
			doc["healthy"], doc["ok"], doc["warn"], doc["fail"])
	}
	active := 0
	for _, s := range sessions {
		if st, _ := s["state"].(string); st == "running" {
			active++
			fmt.Printf("  [running] %-14v %v\n", s["agent"], s["title"])
		}
	}
	if active == 0 {
		fmt.Println("Active runs     0")
	}
	return 0
}

func runFleetDispatch(args []string) int {
	fs := flag.NewFlagSet("run", flag.ContinueOnError)
	agentName := fs.String("agent", "agy", "target coding agent (e.g. agy, claude, claude.air, codex)")
	cwd := fs.String("cwd", ".", "workspace directory (defaults to current directory)")
	worktree := fs.Bool("worktree", false, "create an isolated git worktree")
	branch := fs.String("branch", "", "branch name for worktree")
	if err := fs.Parse(args); err != nil {
		return 2
	}
	prompt := strings.TrimSpace(strings.Join(fs.Args(), " "))
	if prompt == "" {
		fmt.Fprintln(os.Stderr, "usage: superleo run [-agent agy] [-cwd .] [-worktree] <prompt>")
		return 2
	}
	dir := strings.TrimSpace(*cwd)
	if !strings.Contains(*agentName, ".") {
		if abs, err := filepath.Abs(dir); err == nil {
			dir = abs
		}
	}
	payload := map[string]any{
		"agent":    *agentName,
		"prompt":   prompt,
		"cwd":      dir,
		"worktree": *worktree,
		"branch":   *branch,
		"ask":      false,
	}
	var run map[string]any
	if err := callDesktopRPC("StartCodingThread", []any{payload}, &run); err != nil {
		fmt.Fprintln(os.Stderr, err)
		return 1
	}
	fmt.Printf("Dispatched run %v on %s (cwd=%s)\n", run["id"], *agentName, dir)
	return 0
}

func runFleetHandoff(args []string) int {
	fs := flag.NewFlagSet("handoff", flag.ContinueOnError)
	syncDiff := fs.Bool("sync-diff", true, "sync uncommitted git diff into target worktree")
	if err := fs.Parse(args); err != nil {
		return 2
	}
	rest := fs.Args()
	if len(rest) < 2 {
		fmt.Fprintln(os.Stderr, "usage: superleo handoff [-sync-diff=true] <source-agent> <target-agent> [instruction]")
		return 2
	}
	payload := map[string]any{
		"sourceAgent": rest[0],
		"targetAgent": rest[1],
		"instruction": strings.TrimSpace(strings.Join(rest[2:], " ")),
		"syncDiff":    *syncDiff,
		"ask":         false,
	}
	var res map[string]any
	if err := callDesktopRPC("HandoffCodingSession", []any{payload}, &res); err != nil {
		fmt.Fprintln(os.Stderr, err)
		return 1
	}
	fmt.Printf("Handed off %s -> %s", rest[0], rest[1])
	if note, _ := res["syncNote"].(string); note != "" {
		fmt.Printf(" (%s)", note)
	}
	fmt.Println()
	return 0
}

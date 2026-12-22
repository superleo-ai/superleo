package debate

import (
	"fmt"
	"strings"

	"github.com/liliang-cn/agentexec"
)

const reviewDiffInPrompt = 60 << 10

// CLIReadOnlyArgs makes req unable to change files, as far as the CLI can be
// made to: claude runs in plan mode with its editing tools disallowed, codex in
// its read-only sandbox. Any other CLI has no switch for it here, and its
// prompt only asks.
func CLIReadOnlyArgs(req *agentexec.Request, agent string) {
	switch agent {
	case "claude":
		req.PermissionMode = agentexec.PermissionDefault
		// --disallowedTools is variadic: as a separate word it would swallow
		// the prompt, which comes next in argv, as one more tool name.
		req.ExtraArgs = append(req.ExtraArgs, "--permission-mode", "plan",
			"--disallowedTools=Edit,Write,MultiEdit,NotebookEdit")
	case "codex":
		req.PermissionMode = agentexec.PermissionDefault
		req.Sandbox = true
		// -c rather than --sandbox: `codex exec resume` takes no --sandbox.
		req.ExtraArgs = append(req.ExtraArgs, "--skip-git-repo-check", "-c", `sandbox_mode="read-only"`)
	}
}

// CLICanBeReadOnly reports whether read-only mode is enforced for agent.
func CLICanBeReadOnly(agent string) bool {
	return agent == "claude" || agent == "codex" || agent == "agy" || agent == "grok"
}

// ReadOnlyNote is what a debate or review prompt says about not editing: an
// order for every CLI, and for one that cannot be held to it, a warning.
func ReadOnlyNote(agent string) string {
	n := "You are working READ-ONLY. Do not edit, create, move or delete any file, and do not run any command that changes the repository or the machine."
	if !CLICanBeReadOnly(agent) {
		n += " (This tool cannot be locked read-only, so this instruction is the only guard: obey it strictly.)"
	}
	return n
}

// PositionPrompt builds the initial position prompt for one debater.
func PositionPrompt(d *Debate, agent string) string {
	return fmt.Sprintf(`You are one of two engineers independently examining the project in the current directory. Another engineer is doing the same and you will later check each other's work.

%s

The question:
%s

Investigate the code, then answer. Be concrete: cite evidence as path/to/file:LINE. End your answer with a list of your key claims, one per line, each as:
CLAIM: <the claim> (file:line)`, ReadOnlyNote(agent), d.Topic)
}

// ReviewPrompt builds a cross-review round prompt for one debater.
func ReviewPrompt(d *Debate, agent, other, otherText string, round int) string {
	return fmt.Sprintf(`%s

This is review round %d of a debate about the project in the current directory. The question was:
%s

Here is the latest answer of the other engineer (%s), verbatim:
-----
%s
-----

Do not take it on trust: open the files it cites and check each claim against the code. Say where it is right, where it is wrong or incomplete, and where you now change your own view.

End your reply with a block of lines, each starting with one of these words and a colon:
AGREE: <a claim you checked and hold to be true>
DISAGREE: <a claim> because <the reason, with file:line>
REVISED: <your own updated position, one line>`, ReadOnlyNote(agent), round, d.Topic, other, clip(otherText, 24<<10))
}

// JudgePrompt builds the conclusion prompt from all completed debate steps.
func JudgePrompt(d *Debate) string {
	var b strings.Builder
	fmt.Fprintf(&b, "Two engineers (%s and %s) debated a question about the project in the current directory. You are the judge. %s You may open files to settle a point.\n\nThe question:\n%s\n\nThe transcript:\n", d.Agents[0], d.Agents[1], ReadOnlyNote(d.JudgeAgent), d.Topic)
	for _, st := range d.Steps {
		if st.Phase == "conclusion" || st.State != "done" {
			continue
		}
		label := "position"
		if st.Phase == "review" {
			label = fmt.Sprintf("review, round %d", st.Round)
		}
		fmt.Fprintf(&b, "\n##### %s — %s\n%s\n", st.Agent, label, clip(st.Text, 12<<10))
	}
	fmt.Fprintf(&b, `
Write the conclusion in markdown with exactly these four sections, as headings:

## Verdict
The answer to the question, in a short paragraph.

## Agreed
- one bullet per point both sides hold, with evidence

## Disagreements
- one bullet per point they still differ on, each as: <the point> | right: <%s, %s or unresolved> | <why, with file:line evidence>

## Next steps
- one bullet per concrete action, in order

Keep every bullet to one or two sentences, and the verdict to a short paragraph.`, d.Agents[0], d.Agents[1])
	return b.String()
}

// ReviewerPrompt builds the code-review prompt for an implement-review track.
func ReviewerPrompt(rv *ImplementReview, cycle int, report, diff string, stat DiffStat, head string, again bool) string {
	var b strings.Builder
	if again {
		fmt.Fprintf(&b, "%s\n\nThe implementer (%s) has addressed your findings. Review the change again.\n", ReadOnlyNote(rv.Reviewer), rv.Implementer)
	} else {
		fmt.Fprintf(&b, "You are reviewing a change that another engineer (%s) just made in this repository. %s\n\nThe task they were given:\n%s\n", rv.Implementer, ReadOnlyNote(rv.Reviewer), rv.Prompt)
		if strings.TrimSpace(report) != "" {
			fmt.Fprintf(&b, "\nTheir own report of what they did:\n%s\n", clip(report, 6<<10))
		}
	}
	fmt.Fprintf(&b, "\nThe change is the difference between two snapshots of the working tree. You can read it again with `git diff %s %s` (read-only). %d files, +%d -%d. Open the surrounding code whenever the diff alone is not enough.\n", rv.Base, head, stat.Files, stat.Add, stat.Del)
	d := diff
	note := ""
	if len(d) > reviewDiffInPrompt {
		d = d[:reviewDiffInPrompt]
		note = "\n(diff cut here; run the git command above for the rest)"
	}
	fmt.Fprintf(&b, "\n```diff\n%s\n```%s\n", d, note)
	b.WriteString("\nCheck correctness, regressions, missed edge cases, concurrency and error handling, and that the task is actually done. Do not praise; do not restate the diff.\n" +
		"Reply with the first line exactly `VERDICT: APPROVE` or `VERDICT: CHANGES`. After CHANGES, one line per problem, each as:\n- path/to/file.ext:LINE — what is wrong and what to do\nNo other bullets.")
	return b.String()
}

// FixPrompt builds the fix prompt sent back to the implementer after CHANGES.
func FixPrompt(rv *ImplementReview, rev ReviewStep) string {
	var b strings.Builder
	fmt.Fprintf(&b, "The reviewer (%s) found problems with your change:\n", rv.Reviewer)
	if len(rev.Findings) == 0 {
		b.WriteString(clip(rev.Text, 6<<10))
	}
	for _, f := range rev.Findings {
		switch {
		case f.File != "" && f.Line > 0:
			fmt.Fprintf(&b, "- %s:%d — %s\n", f.File, f.Line, f.Text)
		case f.File != "":
			fmt.Fprintf(&b, "- %s — %s\n", f.File, f.Text)
		default:
			fmt.Fprintf(&b, "- %s\n", f.Text)
		}
	}
	b.WriteString("\nFix each one that is right; if you think one is wrong, say why in your reply instead of changing the code. Make no unrelated changes. Reply with what you changed.")
	return b.String()
}

package onedrive

import (
	"strings"
	"unicode/utf8"
)

// MaxName is the longest name a folder or an MCDF takes, in characters.
const MaxName = 100

// refused are the characters OneDrive takes in no name.
const refused = `"*:<>?/\|`

// reserved are the names OneDrive keeps for itself, whatever their capitals.
var reserved = func() map[string]bool {
	names := map[string]bool{"con": true, "prn": true, "aux": true, "nul": true, ".lock": true, "desktop.ini": true}
	for d := '0'; d <= '9'; d++ {
		names["com"+string(d)] = true
		names["lpt"+string(d)] = true
	}
	return names
}()

// CheckFolderName says what is wrong with a name for a folder, in staff's words, or
// nothing. It is the folder's name in OneDrive too, so what OneDrive would refuse is
// refused before anything is sent.
func CheckFolderName(name string) string {
	switch {
	case strings.TrimSpace(name) == "":
		return "Give it a name."
	case utf8.RuneCountInString(name) > MaxName:
		return "At most 100 characters."
	case strings.ContainsAny(name, refused):
		return `Leave out " * : < > ? / \ |, which OneDrive takes in no name.`
	case strings.ContainsFunc(name, func(r rune) bool { return r < 0x20 || r == 0x7f }):
		return "Keep it to one line, with no tabs."
	case name[0] == ' ' || name[len(name)-1] == ' ':
		return "Take the space off the start or the end."
	case strings.HasSuffix(name, "."):
		return "End it with something other than a dot."
	case strings.HasPrefix(name, "~$"):
		return "Start it with something other than ~$."
	case strings.Contains(strings.ToLower(name), "_vti_"):
		return "Leave out _vti_, which OneDrive takes in no name."
	case reserved[strings.ToLower(name)]:
		return "OneDrive keeps that name for itself."
	}
	return ""
}

// McdfExt is the extension an MCDF's file name ends in.
const McdfExt = ".mcdf"

// FileBase is the name an uploaded MCDF is kept under in OneDrive, without its
// extension: the file's own name less ".mcdf", with what OneDrive refuses taken out, or
// "MCDF" when nothing is left. ok is false for a file name that doesn't end in .mcdf.
func FileBase(fileName string) (string, bool) {
	if len(fileName) <= len(McdfExt) || !strings.EqualFold(fileName[len(fileName)-len(McdfExt):], McdfExt) {
		return "", false
	}
	base := cleanName(fileName[:len(fileName)-len(McdfExt)])
	if r := []rune(base); len(r) > MaxName {
		base = strings.TrimRight(string(r[:MaxName]), " .")
	}
	lower := strings.ToLower(base)
	if base == "" || reserved[lower] || strings.HasPrefix(base, "~$") || strings.Contains(lower, "_vti_") {
		base = strings.TrimSpace("MCDF " + strings.ReplaceAll(strings.TrimPrefix(base, "~$"), "_vti_", ""))
	}
	return base, true
}

// cleanName drops what OneDrive refuses in a name: its reserved characters and control
// characters, runs of spaces, and spaces or dots at the end.
func cleanName(name string) string {
	name = strings.Map(func(r rune) rune {
		if r < 0x20 || r == 0x7f || strings.ContainsRune(refused, r) {
			return -1
		}
		return r
	}, name)
	return strings.TrimRight(strings.Join(strings.Fields(name), " "), " .")
}

// ScreenshotExt is the extension a screenshot of the content type is kept under.
func ScreenshotExt(contentType string) string {
	switch contentType {
	case "image/png":
		return ".png"
	case "image/webp":
		return ".webp"
	}
	return ".jpg"
}

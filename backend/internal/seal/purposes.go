package seal

import "strconv"

// The purposes of the secrets kept in a column of the row they belong to. Each names the
// column and the row, so a sealed value copied to another row, or another column, won't
// open there. A value saved under one of these names opens only under it: renaming one
// loses what it sealed.

// AnnouncementWebhook is the Discord webhook of an announcement type.
func AnnouncementWebhook(typeID int64) Purpose { return rowPurpose("announcement-webhook", typeID) }

// EmaWebhook is the Discord webhook of a day of a plaque board.
func EmaWebhook(windowID int64) Purpose { return rowPurpose("ema-webhook", windowID) }

// GposeWebhook is the Discord webhook of a gpose booth.
func GposeWebhook(boothID int64) Purpose { return rowPurpose("gpose-webhook", boothID) }

// DrawingLink is the token of a garapon player's drawing link.
func DrawingLink(playerID int64) Purpose { return rowPurpose("drawing-link", playerID) }

// Setting is the value of a setting that is a secret: a webhook or an API key.
func Setting(key string) Purpose { return Purpose("setting/" + key) }

func rowPurpose(column string, id int64) Purpose {
	return Purpose(column + "/" + strconv.FormatInt(id, 10))
}

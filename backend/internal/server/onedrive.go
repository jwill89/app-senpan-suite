package server

import (
	"context"
	"time"
)

// The MCDF library's daily check (onedrive.Service.Check): it holds the library to its
// records in OneDrive, ends the uploads given up on, keeps the thumbnails, and renews
// the owner's sign-in, which Microsoft lets lapse after 90 days unused. Connecting
// OneDrive asks for it at once.

// oneDriveCheckInterval is how often the check runs without being asked.
const oneDriveCheckInterval = 24 * time.Hour

// RunOneDriveScheduler runs the MCDF library's check once at start, daily, and when
// asked, until ctx is canceled. Safe to call in a goroutine.
func (s *Server) RunOneDriveScheduler(ctx context.Context) {
	runNudgedScheduler(ctx, "onedrive", oneDriveCheckInterval, s.oneDrive.Nudged(), func() { s.oneDrive.Check(ctx) })
}

package job

import (
	"github.com/mhsanaei/3x-ui/v3/internal/logger"
	"github.com/mhsanaei/3x-ui/v3/internal/web/service"
)

// CertPinJob keeps the certificate hashes in share links in step with the
// certificate files, whether the panel, an ACME client or the operator renewed them.
type CertPinJob struct {
	certPinService service.CertPinService
}

// NewCertPinJob returns the pin job.
func NewCertPinJob() *CertPinJob { return new(CertPinJob) }

func (j *CertPinJob) Run() {
	if err := j.certPinService.Sync(); err != nil {
		logger.Warning("certificate pins:", err)
	}
}

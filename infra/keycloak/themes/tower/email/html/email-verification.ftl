<#import "template.ftl" as layout>
<@layout.emailLayout title=msg("emailVerificationTitle") link=link action=msg("emailVerificationAction") note=msg("emailVerificationNote", linkExpirationFormatter(linkExpiration))>
<p>${msg("emailVerificationIntro")}</p>
</@layout.emailLayout>

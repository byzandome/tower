<#import "template.ftl" as layout>
<@layout.emailLayout title=msg("passwordResetTitle") link=link action=msg("passwordResetAction") note=msg("passwordResetNote", linkExpirationFormatter(linkExpiration))>
<p>${msg("passwordResetIntro")}</p>
</@layout.emailLayout>

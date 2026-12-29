<#import "template.ftl" as layout>
<@layout.emailLayout title=msg("emailUpdateConfirmationTitle") link=link action=msg("emailUpdateConfirmationAction") note=msg("emailUpdateConfirmationNote", linkExpirationFormatter(linkExpiration))>
<p>${msg("emailUpdateConfirmationIntro", newEmail)}</p>
</@layout.emailLayout>

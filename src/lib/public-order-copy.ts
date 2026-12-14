import type { PublicLanguageCode } from '../types';

const pt = {
  chooseLanguage: 'Escolha seu idioma',
  orderConfirmed: 'Pedido enviado!',
  guestQuestion: 'Como você se chama?',
  guestHint: 'Seu nome ajuda a equipe a identificar a mesa.',
  guestPlaceholder: 'Seu primeiro nome',
  guestSave: 'Salvar nome',
  guestSaving: 'Salvando…',
  guestFailure: 'Seu pedido já foi enviado. Não foi possível salvar o nome.',
  guestViewBill: 'Ver minha conta',
};

export const orderConfirmationCopy = {
  'pt-BR': pt,
  'en-US': {
    chooseLanguage: 'Choose your language',
    orderConfirmed: 'Order sent!',
    guestQuestion: 'What’s your name?',
    guestHint: 'Your name helps our team identify your table.',
    guestPlaceholder: 'First name',
    guestSave: 'Save name',
    guestSaving: 'Saving…',
    guestFailure: 'Your order was sent. We couldn’t save your name.',
    guestViewBill: 'View my bill',
  },
  'es-ES': {
    chooseLanguage: 'Elige tu idioma',
    orderConfirmed: '¡Pedido enviado!',
    guestQuestion: '¿Cómo te llamas?',
    guestHint: 'Tu nombre ayuda al equipo a identificar tu mesa.',
    guestPlaceholder: 'Tu nombre',
    guestSave: 'Guardar nombre',
    guestSaving: 'Guardando…',
    guestFailure: 'Tu pedido ya se envió. No pudimos guardar tu nombre.',
    guestViewBill: 'Ver mi cuenta',
  },
  'fr-FR': {
    chooseLanguage: 'Choisissez votre langue',
    orderConfirmed: 'Commande envoyée !',
    guestQuestion: 'Comment vous appelez-vous ?',
    guestHint: 'Votre prénom nous aide à identifier votre table.',
    guestPlaceholder: 'Votre prénom',
    guestSave: 'Enregistrer',
    guestSaving: 'Enregistrement…',
    guestFailure: 'Votre commande a été envoyée. Impossible d’enregistrer votre prénom.',
    guestViewBill: 'Voir mon addition',
  },
} satisfies Record<PublicLanguageCode, Record<keyof typeof pt, string>>;
